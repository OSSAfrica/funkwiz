import { CLOSING_DAYS, organizationNameProblem } from "./organization-policy";
import { audit, keepOutStatement } from "./organizations.server";
import { PAUSED, type WorkspaceRole } from "./workspace-policy";

const DAY = 24 * 60 * 60 * 1000;
/** Rooms emptied in one run, which keeps it within a Worker's limits. */
const ROOMS_PER_RUN = 40;

// Every condition runs inside the write, so two changes at the same moment can't
// both pass a check that only one of them should.
const actorIsOwner =
  "EXISTS (SELECT 1 FROM member actor WHERE actor.organization_id = ?1 AND actor.user_id = ?2 AND actor.role = 'owner')";
const anotherOwner =
  "EXISTS (SELECT 1 FROM member other WHERE other.organization_id = member.organization_id AND other.role = 'owner' AND other.id != member.id)";
// Nobody can be separated from the classroom that came with their account.
const notTheirOwnClassroom =
  "NOT EXISTS (SELECT 1 FROM hosted_tenant WHERE hosted_tenant.organization_id = member.organization_id AND hosted_tenant.user_id = member.user_id)";
const gone =
  "NOT EXISTS (SELECT 1 FROM member WHERE organization_id = ?1 AND user_id = ?2)";

/**
 * What happens to someone's work once they are gone. On the hosted service their
 * drafts go to their own classroom. What they shared passes to a colleague.
 */
function settleWork(
  db: D1Database,
  workspaceId: string,
  userId: string,
  recipient: string | null,
) {
  const own =
    "(SELECT organization_id FROM hosted_tenant WHERE user_id = ?2 AND organization_id != ?1)";
  const statements = [
    db
      .prepare(
        `UPDATE quiz SET workspace_id = ${own} WHERE workspace_id = ?1 AND owner_id = ?2 AND visibility = 'private' AND ${own} IS NOT NULL AND ${gone}`,
      )
      .bind(workspaceId, userId),
  ];
  if (!recipient) return statements;
  const takesOver = `${gone} AND EXISTS (SELECT 1 FROM member WHERE organization_id = ?1 AND user_id = ?3 AND role != '${PAUSED}')`;
  return [
    ...statements,
    ...[
      `UPDATE quiz SET owner_id = ?3 WHERE workspace_id = ?1 AND owner_id = ?2 AND visibility = 'workspace' AND ${takesOver}`,
      `UPDATE live_session SET owner_id = ?3 WHERE workspace_id = ?1 AND owner_id = ?2 AND report IS NOT NULL AND status NOT IN ('lobby','active') AND ${takesOver}`,
    ].map((sql) => db.prepare(sql).bind(workspaceId, userId, recipient)),
  ];
}

export type MemberChange =
  | { type: "role"; role: WorkspaceRole }
  | { type: "pause" }
  | { type: "remove"; handOverTo: string | null };

export async function changeMember(
  db: D1Database,
  workspaceId: string,
  actorId: string,
  memberId: string,
  change: MemberChange,
  now = Date.now(),
) {
  const target = await db
    .prepare(
      "SELECT user_id AS userId, role FROM member WHERE id = ? AND organization_id = ?",
    )
    .bind(memberId, workspaceId)
    .first<{ userId: string; role: string }>();
  if (!target)
    throw new Error("They are no longer a member. Refresh your member list.");
  if (change.type === "pause" && target.userId === actorId)
    throw new Error("You can’t pause your own access.");
  if (change.type === "remove" && change.handOverTo === target.userId)
    throw new Error("Choose a colleague who is staying.");
  const role = change.type === "role" ? change.role : "teacher";
  const allowed = `id = ?3 AND organization_id = ?1 AND ${notTheirOwnClassroom} AND EXISTS (SELECT 1 FROM member actor WHERE actor.user_id = ?2 AND actor.organization_id = ?1 AND actor.role IN ('owner','admin') AND (member.role != 'owner' OR actor.role = 'owner') AND (?4 != 'owner' OR actor.role = 'owner')) AND (role != 'owner' OR ${anotherOwner})`;
  const args = [workspaceId, actorId, memberId, role];
  const [result] = await db.batch(
    change.type === "remove"
      ? [
          db.prepare(`DELETE FROM member WHERE ${allowed}`).bind(...args),
          ...settleWork(db, workspaceId, target.userId, change.handOverTo),
        ]
      : [
          db
            .prepare(`UPDATE member SET role = ?5 WHERE ${allowed}`)
            .bind(...args, change.type === "pause" ? PAUSED : role),
        ],
  );
  if (!result.meta.changes)
    throw new Error(
      "This change is not permitted. Keep at least one owner and refresh your membership list.",
    );
  const record = (action: string, subject: string) =>
    audit(db, workspaceId, actorId, action, subject, now);
  if (change.type === "remove")
    await db.batch([
      // Otherwise a join link they still have would let them straight back in.
      keepOutStatement(db, workspaceId, target.userId),
      record("member.removed", target.userId),
      ...(change.handOverTo
        ? [record("work.handed-over", change.handOverTo)]
        : []),
    ]);
  else
    await record(
      change.type === "pause"
        ? "member.paused"
        : target.role === PAUSED
          ? "member.let-back-in"
          : "member.role-changed",
      target.userId,
    ).run();
  return { userId: target.userId, lostAccess: change.type !== "role" };
}

export async function leaveOrganization(
  db: D1Database,
  workspaceId: string,
  userId: string,
  now = Date.now(),
) {
  const state = await db
    .prepare(
      `SELECT role, ${anotherOwner} AS otherOwner, ${notTheirOwnClassroom} AS canLeave,
        (SELECT title FROM live_session WHERE workspace_id = ?1 AND owner_id = ?2 AND status IN ('lobby','active') AND expires_at > ?3 LIMIT 1) AS openGame,
        (SELECT other.user_id FROM member other WHERE other.organization_id = ?1 AND other.user_id != ?2 AND other.role = 'owner' ORDER BY other.created_at, other.id LIMIT 1) AS recipient
        FROM member WHERE organization_id = ?1 AND user_id = ?2`,
    )
    .bind(workspaceId, userId, now)
    .first<{
      role: string;
      otherOwner: number;
      canLeave: number;
      openGame: string | null;
      recipient: string | null;
    }>();
  if (!state) throw new Error("You have already left this workspace.");
  if (!state.canLeave)
    throw new Error("This is your own classroom, so you can’t leave it.");
  if (state.role === "owner" && !state.otherOwner)
    throw new Error(
      "You are the only owner. Make someone else the owner first, or close the workspace.",
    );
  if (state.openGame)
    throw new Error(`Finish or close “${state.openGame}” before you leave.`);
  const [left] = await db.batch([
    db
      .prepare(
        `DELETE FROM member WHERE organization_id = ?1 AND user_id = ?2 AND ${notTheirOwnClassroom} AND (role != 'owner' OR ${anotherOwner}) AND NOT EXISTS (SELECT 1 FROM live_session WHERE workspace_id = ?1 AND owner_id = ?2 AND status IN ('lobby','active') AND expires_at > ?3)`,
      )
      .bind(workspaceId, userId, now),
    ...settleWork(db, workspaceId, userId, state.recipient),
  ]);
  if (!left.meta.changes)
    throw new Error("Something changed just now. Refresh and try again.");
  await audit(db, workspaceId, userId, "member.left", null, now).run();
}

/** One step, so a workspace is never without an owner. */
export async function transferOwnership(
  db: D1Database,
  workspaceId: string,
  actorId: string,
  memberId: string,
  now = Date.now(),
) {
  const result = await db
    .prepare(
      `UPDATE member SET role = CASE WHEN user_id = ?2 THEN 'admin' ELSE 'owner' END WHERE organization_id = ?1 AND (user_id = ?2 OR id = ?3) AND ${actorIsOwner} AND NOT EXISTS (SELECT 1 FROM hosted_tenant WHERE organization_id = ?1 AND user_id = ?2) AND EXISTS (SELECT 1 FROM member target WHERE target.id = ?3 AND target.organization_id = ?1 AND target.user_id != ?2 AND target.role IN ('admin','teacher'))`,
    )
    .bind(workspaceId, actorId, memberId)
    .run();
  if (!result.meta.changes)
    throw new Error(
      "Ownership wasn’t transferred. Choose an active Admin or Teacher.",
    );
  await audit(
    db,
    workspaceId,
    actorId,
    "ownership.transferred",
    memberId,
    now,
  ).run();
}

async function ownerChange(
  db: D1Database,
  workspaceId: string,
  actorId: string,
  column: "name" | "logo",
  value: string | null,
  action: string,
  now: number,
) {
  const result = await db
    .prepare(
      `UPDATE organization SET ${column} = ?3 WHERE id = ?1 AND ${actorIsOwner}`,
    )
    .bind(workspaceId, actorId, value)
    .run();
  if (!result.meta.changes) throw new Error("Only an owner can change this.");
  await audit(db, workspaceId, actorId, action, null, now).run();
}
export async function renameOrganization(
  db: D1Database,
  workspaceId: string,
  actorId: string,
  name: string,
  now = Date.now(),
) {
  const problem = organizationNameProblem(name);
  if (problem) throw new Error(problem);
  await ownerChange(
    db,
    workspaceId,
    actorId,
    "name",
    name.trim(),
    "workspace.renamed",
    now,
  );
}
/** The caller has already checked the picture. */
export const saveLogo = (
  db: D1Database,
  workspaceId: string,
  actorId: string,
  logo: string | null,
  now = Date.now(),
) =>
  ownerChange(
    db,
    workspaceId,
    actorId,
    "logo",
    logo,
    logo ? "logo.changed" : "logo.removed",
    now,
  );

export async function startClosing(
  db: D1Database,
  workspaceId: string,
  actorId: string,
  typedName: string,
  now = Date.now(),
) {
  const found = await db
    .prepare("SELECT name FROM organization WHERE id = ?")
    .bind(workspaceId)
    .first<{ name: string }>();
  if (found?.name.trim() !== typedName.trim())
    throw new Error("That doesn’t match the name. Nothing was closed.");
  const closesAt = now + CLOSING_DAYS * DAY;
  const result = await db
    .prepare(
      `INSERT INTO workspace_closing (organization_id, requested_by, closes_at, created_at) SELECT organization_id, ?2, ?3, ?4 FROM organization_profile WHERE organization_id = ?1 AND ${actorIsOwner} ON CONFLICT(organization_id) DO NOTHING`,
    )
    .bind(workspaceId, actorId, closesAt, now)
    .run();
  if (!result.meta.changes)
    throw new Error(
      "Only an owner can close a school or organization, and only once.",
    );
  await audit(db, workspaceId, actorId, "closing.started", null, now).run();
}
export async function cancelClosing(
  db: D1Database,
  workspaceId: string,
  actorId: string,
  now = Date.now(),
) {
  const result = await db
    .prepare(
      `DELETE FROM workspace_closing WHERE organization_id = ?1 AND ${actorIsOwner}`,
    )
    .bind(workspaceId, actorId)
    .run();
  if (!result.meta.changes)
    throw new Error("Only an owner can stop the closing.");
  await audit(db, workspaceId, actorId, "closing.stopped", null, now).run();
}

/**
 * Deletes each organization whose waiting period is over. Everyone's own quizzes
 * go to their own classroom; reports, members and settings are deleted.
 */
export async function closeDueOrganizations(
  db: D1Database,
  discardRoom: (code: string, sessionId: string) => Promise<void>,
  now = Date.now(),
) {
  const due = await db
    .prepare(
      "SELECT organization_id AS id FROM workspace_closing WHERE closes_at <= ? ORDER BY closes_at LIMIT 10",
    )
    .bind(now)
    .all<{ id: string }>();
  let rooms = ROOMS_PER_RUN;
  for (const { id } of due.results) {
    try {
      // Rooms hold students' answers, so they go first. A failure tries again.
      const games = (
        await db
          .prepare(
            "SELECT id, code FROM live_session WHERE workspace_id = ? AND expires_at > ? LIMIT ?",
          )
          .bind(id, now, rooms + 1)
          .all<{ id: string; code: string }>()
      ).results;
      const batch = games.slice(0, rooms);
      for (const game of batch) await discardRoom(game.code, game.id);
      rooms -= batch.length;
      const isDue =
        "EXISTS (SELECT 1 FROM workspace_closing WHERE organization_id = ?1 AND closes_at <= ?2)";
      const run = (sql: string, ...extra: unknown[]) =>
        db.prepare(`${sql} AND ${isDue}`).bind(id, now, ...extra);
      if (games.length > batch.length) {
        // The rest wait for the next run; what is already empty is not redone.
        if (batch.length)
          await db.batch(
            batch.map((game) =>
              run(
                "DELETE FROM live_session WHERE workspace_id = ?1 AND id = ?3",
                game.id,
              ),
            ),
          );
        return;
      }
      await db.batch([
        run(
          "UPDATE quiz SET visibility = 'private', workspace_id = (SELECT organization_id FROM hosted_tenant WHERE user_id = quiz.owner_id) WHERE workspace_id = ?1 AND EXISTS (SELECT 1 FROM hosted_tenant WHERE user_id = quiz.owner_id)",
        ),
        run("DELETE FROM quiz WHERE workspace_id = ?1"),
        run("DELETE FROM live_session WHERE workspace_id = ?1"),
        run(
          "DELETE FROM quiz_ai_usage WHERE scope_type = 'workspace' AND scope_id = ?1",
        ),
        run("DELETE FROM organization WHERE id = ?1"),
      ]);
    } catch {
      console.error(JSON.stringify({ event: "organization_close_failed", id }));
    }
  }
}
