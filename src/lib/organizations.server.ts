import { createHash, randomBytes } from "node:crypto";
import {
  INVITATIONS_PER_DAY,
  JOIN_LINK_DAYS,
  MEMBERS_PER_ORGANIZATION,
  ORGANIZATIONS_PER_PERSON,
  emailDomain,
  organizationNameProblem,
  schoolDomain,
  type OrganizationKind,
} from "./organization-policy";

const DAY = 24 * 60 * 60 * 1000;
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const validToken = (token: string) => /^[A-Za-z0-9_-]{43}$/.test(token);

/** The subject may be a member or a user. Either way their name can be shown. */
export function audit(
  db: D1Database,
  workspaceId: string,
  actorId: string,
  action: string,
  subjectId: string | null,
  now: number,
  // Written only when the change before it in the same batch took effect.
  condition = "1 = 1",
  ...args: unknown[]
) {
  return db
    .prepare(
      `INSERT INTO workspace_audit (id, workspace_id, actor_id, action, subject_id, subject_user_id, created_at) SELECT ?, ?, ?, ?, ?, COALESCE((SELECT user_id FROM member WHERE id = ?), (SELECT id FROM user WHERE id = ?)), ? WHERE ${condition}`,
    )
    .bind(
      crypto.randomUUID(),
      workspaceId,
      actorId,
      action,
      subjectId,
      subjectId,
      subjectId,
      now,
      ...args,
    );
}

/** Signing in returns here, as long as the teacher still belongs to it. */
export function rememberWorkspace(
  db: D1Database,
  userId: string,
  workspaceId: string,
) {
  return db
    .prepare(
      "UPDATE hosted_tenant SET last_organization_id = ?1 WHERE user_id = ?2 AND EXISTS (SELECT 1 FROM member WHERE organization_id = ?1 AND user_id = ?2)",
    )
    .bind(workspaceId, userId)
    .run();
}
export async function lastWorkspace(db: D1Database, userId: string) {
  const row = await db
    .prepare(
      "SELECT member.organization_id AS id FROM hosted_tenant JOIN member ON member.organization_id = hosted_tenant.last_organization_id AND member.user_id = hosted_tenant.user_id AND member.role != 'paused' WHERE hosted_tenant.user_id = ?",
    )
    .bind(userId)
    .first<{ id: string }>();
  return row?.id ?? null;
}

export async function organizationsCreated(db: D1Database, userId: string) {
  return (await db
    .prepare(
      "SELECT COUNT(*) AS n FROM organization_profile WHERE created_by = ?",
    )
    .bind(userId)
    .first<{ n: number }>())!.n;
}

export async function createOrganization(
  db: D1Database,
  userId: string,
  input: { name: string; kind: OrganizationKind },
  now = Date.now(),
) {
  const problem = organizationNameProblem(input.name);
  if (problem) throw new Error(problem);
  const id = crypto.randomUUID();
  const name = input.name.trim();
  const slug = `${
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || input.kind
  }-${id.slice(0, 8)}`;
  const made = "EXISTS (SELECT 1 FROM organization WHERE id = ?)";
  // One transaction, and the first statement holds the limit for the others.
  const [created] = await db.batch([
    db
      .prepare(
        "INSERT INTO organization (id, name, slug, logo, metadata, created_at) SELECT ?, ?, ?, NULL, NULL, ? WHERE (SELECT COUNT(*) FROM organization_profile WHERE created_by = ?) < ?",
      )
      .bind(id, name, slug, now, userId, ORGANIZATIONS_PER_PERSON),
    db
      .prepare(
        `INSERT INTO organization_profile (organization_id, kind, created_by, approve_joins, created_at) SELECT ?, ?, ?, 1, ? WHERE ${made}`,
      )
      .bind(id, input.kind, userId, now, id),
    db
      .prepare(
        `INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT ?, ?, ?, 'owner', ? WHERE ${made}`,
      )
      .bind(crypto.randomUUID(), id, userId, now, id),
    audit(db, id, userId, "organization.created", null, now, made, id),
  ]);
  if (!created.meta.changes)
    throw new Error(
      `You can create up to ${ORGANIZATIONS_PER_PERSON} schools or organizations.`,
    );
  return { id };
}

export async function invitationsLeft(
  db: D1Database,
  workspaceId: string,
  userId: string,
  now = Date.now(),
) {
  const sent = (await db
    .prepare(
      "SELECT MAX((SELECT COUNT(*) FROM invitation WHERE inviter_id = ?1 AND created_at > ?3), (SELECT COUNT(*) FROM invitation WHERE organization_id = ?2 AND created_at > ?3)) AS n",
    )
    .bind(userId, workspaceId, now - DAY)
    .first<{ n: number }>())!.n;
  return Math.max(0, INVITATIONS_PER_DAY - sent);
}

export async function createJoinLink(
  db: D1Database,
  workspaceId: string,
  actorId: string,
  now = Date.now(),
) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = now + JOIN_LINK_DAYS * DAY;
  const [saved] = await db.batch([
    db
      .prepare(
        "INSERT INTO workspace_join_link (organization_id, token_hash, expires_at, created_at) SELECT organization_id, ?, ?, ? FROM organization_profile WHERE organization_id = ? ON CONFLICT(organization_id) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at, created_at = excluded.created_at",
      )
      .bind(hash(token), expiresAt, now, workspaceId),
    audit(
      db,
      workspaceId,
      actorId,
      "join-link.created",
      null,
      now,
      "EXISTS (SELECT 1 FROM organization_profile WHERE organization_id = ?)",
      workspaceId,
    ),
  ]);
  if (!saved.meta.changes)
    throw new Error("Only a school or organization can have a join link.");
  return { token, expiresAt };
}
export async function removeJoinLink(
  db: D1Database,
  workspaceId: string,
  actorId: string,
  now = Date.now(),
) {
  await db.batch([
    audit(
      db,
      workspaceId,
      actorId,
      "join-link.turned-off",
      null,
      now,
      "EXISTS (SELECT 1 FROM workspace_join_link WHERE organization_id = ?)",
      workspaceId,
    ),
    db
      .prepare("DELETE FROM workspace_join_link WHERE organization_id = ?")
      .bind(workspaceId),
  ]);
}
export async function setApproveJoins(
  db: D1Database,
  workspaceId: string,
  actorId: string,
  approve: boolean,
  now = Date.now(),
) {
  await db.batch([
    db
      .prepare(
        "UPDATE organization_profile SET approve_joins = ? WHERE organization_id = ?",
      )
      .bind(approve ? 1 : 0, workspaceId),
    audit(
      db,
      workspaceId,
      actorId,
      approve ? "join-approval.turned-on" : "join-approval.turned-off",
      null,
      now,
    ),
  ]);
}

/** A teacher proves the domain with the record this returns. */
export async function chooseDomain(
  db: D1Database,
  workspaceId: string,
  value: string,
) {
  const domain = schoolDomain(value);
  if (!domain)
    throw new Error(
      "Enter your school’s own email domain, such as school.example. Shared ones such as gmail.com cannot be used.",
    );
  // The same domain keeps its record, so a second look never breaks the first.
  const saved = await db
    .prepare(
      "INSERT INTO workspace_domain (organization_id, domain, proof, verified_at) SELECT organization_id, ?, ?, NULL FROM organization_profile WHERE organization_id = ? ON CONFLICT(organization_id) DO UPDATE SET domain = excluded.domain, proof = excluded.proof, verified_at = NULL WHERE workspace_domain.domain != excluded.domain",
    )
    .bind(
      domain,
      `funkwiz-verify=${randomBytes(18).toString("base64url")}`,
      workspaceId,
    )
    .run();
  const row = await domainOf(db, workspaceId);
  if (!saved.meta.changes && !row)
    throw new Error("Only a school or organization can have an email domain.");
}
export function domainOf(db: D1Database, workspaceId: string) {
  return db
    .prepare(
      "SELECT domain, proof, verified_at AS verifiedAt FROM workspace_domain WHERE organization_id = ?",
    )
    .bind(workspaceId)
    .first<{ domain: string; proof: string; verifiedAt: number | null }>();
}
export async function removeDomain(
  db: D1Database,
  workspaceId: string,
  actorId: string,
  now = Date.now(),
) {
  await db.batch([
    audit(
      db,
      workspaceId,
      actorId,
      "domain.removed",
      null,
      now,
      "EXISTS (SELECT 1 FROM workspace_domain WHERE organization_id = ?)",
      workspaceId,
    ),
    db
      .prepare("DELETE FROM workspace_domain WHERE organization_id = ?")
      .bind(workspaceId),
  ]);
}
async function textRecords(domain: string) {
  const url = new URL("https://cloudflare-dns.com/dns-query");
  url.searchParams.set("name", domain);
  url.searchParams.set("type", "TXT");
  const response = await fetch(url.href, {
    headers: { accept: "application/dns-json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Lookup failed");
  const result = (await response.json()) as {
    Answer?: { type: number; data: string }[];
  };
  // Long records arrive as several quoted parts.
  return (result.Answer ?? [])
    .filter((answer) => answer.type === 16)
    .map((answer) => answer.data.replace(/"\s+"/g, "").replace(/^"|"$/g, ""));
}
export async function verifyDomain(
  db: D1Database,
  workspaceId: string,
  actorId: string,
  now = Date.now(),
) {
  const row = await domainOf(db, workspaceId);
  if (!row) throw new Error("Enter your email domain first.");
  if (row.verifiedAt) return;
  let records: string[];
  try {
    records = await textRecords(row.domain);
  } catch {
    throw new Error("We couldn’t check the domain. Please try again shortly.");
  }
  if (!records.includes(row.proof))
    throw new Error(
      `We couldn’t find that record on ${row.domain} yet. New records can take a few hours to appear.`,
    );
  // The domain and proof are checked again, in case someone changed them.
  const verified = await db
    .prepare(
      "UPDATE workspace_domain SET verified_at = ? WHERE organization_id = ? AND domain = ? AND proof = ? AND NOT EXISTS (SELECT 1 FROM workspace_domain other WHERE other.domain = workspace_domain.domain AND other.verified_at IS NOT NULL)",
    )
    .bind(now, workspaceId, row.domain, row.proof)
    .run();
  if (!verified.meta.changes)
    throw new Error(
      "Another school or organization already uses this domain on Funkwiz.",
    );
  await audit(db, workspaceId, actorId, "domain.verified", null, now).run();
}

type Standing = "member" | "paused" | "pending" | "declined";
type Joinable = {
  id: string;
  name: string;
  kind: OrganizationKind;
  approveJoins: number;
  verifiedDomain: string | null;
};
const joinable =
  "SELECT organization.id, organization.name, profile.kind, profile.approve_joins AS approveJoins, (SELECT domain FROM workspace_domain WHERE organization_id = organization.id AND verified_at IS NOT NULL) AS verifiedDomain FROM organization JOIN organization_profile profile ON profile.organization_id = organization.id AND NOT EXISTS (SELECT 1 FROM workspace_closing closing WHERE closing.organization_id = organization.id)";

export async function organizationByLink(
  db: D1Database,
  token: string,
  now = Date.now(),
) {
  if (!validToken(token)) return null;
  return db
    .prepare(
      `${joinable} JOIN workspace_join_link link ON link.organization_id = organization.id WHERE link.token_hash = ? AND link.expires_at > ?`,
    )
    .bind(hash(token), now)
    .first<Joinable>();
}
/** Only for a confirmed email address, and only for a proven domain. */
export async function organizationByEmail(db: D1Database, email: string) {
  return db
    .prepare(
      `${joinable} JOIN workspace_domain domain ON domain.organization_id = organization.id WHERE domain.domain = ? AND domain.verified_at IS NOT NULL`,
    )
    .bind(emailDomain(email))
    .first<Joinable>();
}
export async function standing(
  db: D1Database,
  workspaceId: string,
  userId: string,
): Promise<Standing | "none"> {
  const row = await db
    .prepare(
      "SELECT COALESCE((SELECT CASE role WHEN 'paused' THEN 'paused' ELSE 'member' END FROM member WHERE organization_id = ?1 AND user_id = ?2), (SELECT status FROM workspace_join_request WHERE organization_id = ?1 AND user_id = ?2), 'none') AS standing",
    )
    .bind(workspaceId, userId)
    .first<{ standing: Standing | "none" }>();
  return row!.standing;
}

const addMember = `INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT ?1, ?2, ?3, 'teacher', ?4 WHERE NOT EXISTS (SELECT 1 FROM member WHERE organization_id = ?2 AND user_id = ?3) AND (SELECT COUNT(*) FROM member WHERE organization_id = ?2) < ${MEMBERS_PER_ORGANIZATION}`;
const full = `This workspace already has ${MEMBERS_PER_ORGANIZATION} members.`;

export async function askToJoin(
  db: D1Database,
  userId: string,
  workspace: Joinable,
  via: "link" | "domain",
  now = Date.now(),
): Promise<Standing> {
  const current = await standing(db, workspace.id, userId);
  if (current !== "none") return current;
  // Reads the setting again, so turning approval on applies at once.
  const memberId = crypto.randomUUID();
  const [, joined] = await db.batch([
    db
      .prepare(
        "INSERT OR IGNORE INTO workspace_join_request (id, organization_id, user_id, via, status, created_at) SELECT ?, organization_id, ?, ?, 'pending', ? FROM organization_profile WHERE organization_id = ? AND approve_joins = 1",
      )
      .bind(crypto.randomUUID(), userId, via, now, workspace.id),
    db
      .prepare(
        `${addMember} AND EXISTS (SELECT 1 FROM organization_profile WHERE organization_id = ?2 AND approve_joins = 0)`,
      )
      .bind(memberId, workspace.id, userId, now),
    audit(
      db,
      workspace.id,
      userId,
      `member.joined-by-${via}`,
      memberId,
      now,
      "EXISTS (SELECT 1 FROM member WHERE id = ?)",
      memberId,
    ),
  ]);
  if (joined.meta.changes) return "member";
  const after = await standing(db, workspace.id, userId);
  if (after === "none") throw new Error(full);
  return after;
}

/** Nobody new joins a school that is about to be deleted. */
export async function assertNotClosing(db: D1Database, workspaceId: string) {
  const closing = await db
    .prepare("SELECT 1 FROM workspace_closing WHERE organization_id = ?")
    .bind(workspaceId)
    .first();
  if (closing)
    throw new Error("This workspace is closing, so nobody new can join.");
}

export async function joinRequests(db: D1Database, workspaceId: string) {
  return (
    await db
      .prepare(
        "SELECT request.id, request.via, request.created_at AS createdAt, user.id AS userId, user.name, user.email FROM workspace_join_request request JOIN user ON user.id = request.user_id WHERE request.organization_id = ? AND request.status = 'pending' ORDER BY request.created_at LIMIT 100",
      )
      .bind(workspaceId)
      .all<{
        id: string;
        via: "link" | "domain";
        createdAt: number;
        userId: string;
        name: string;
        email: string;
      }>()
  ).results;
}
export async function countJoinRequests(db: D1Database, workspaceId: string) {
  return (await db
    .prepare(
      "SELECT COUNT(*) AS n FROM workspace_join_request WHERE organization_id = ? AND status = 'pending'",
    )
    .bind(workspaceId)
    .first<{ n: number }>())!.n;
}
export async function answerJoinRequest(
  db: D1Database,
  workspaceId: string,
  actorId: string,
  requestId: string,
  approve: boolean,
  now = Date.now(),
) {
  const request = await db
    .prepare(
      "SELECT user_id AS userId FROM workspace_join_request WHERE id = ? AND organization_id = ? AND status = 'pending'",
    )
    .bind(requestId, workspaceId)
    .first<{ userId: string }>();
  if (!request)
    throw new Error("Someone already answered this request. Refresh the list.");
  if (!approve) {
    await db.batch([
      db
        .prepare(
          "UPDATE workspace_join_request SET status = 'declined' WHERE id = ? AND status = 'pending'",
        )
        .bind(requestId),
      audit(
        db,
        workspaceId,
        actorId,
        "join-request.declined",
        request.userId,
        now,
      ),
    ]);
    return;
  }
  await assertNotClosing(db, workspaceId);
  const memberId = crypto.randomUUID();
  const belongs =
    "EXISTS (SELECT 1 FROM member WHERE organization_id = ? AND user_id = ?)";
  const pending =
    "EXISTS (SELECT 1 FROM workspace_join_request WHERE id = ?5 AND status = 'pending')";
  await db.batch([
    db
      .prepare(`${addMember} AND ${pending}`)
      .bind(memberId, workspaceId, request.userId, now, requestId),
    audit(
      db,
      workspaceId,
      actorId,
      "join-request.approved",
      memberId,
      now,
      "EXISTS (SELECT 1 FROM member WHERE id = ?)",
      memberId,
    ),
    db
      .prepare(
        `DELETE FROM workspace_join_request WHERE id = ? AND status = 'pending' AND ${belongs}`,
      )
      .bind(requestId, workspaceId, request.userId),
  ]);
  if ((await standing(db, workspaceId, request.userId)) !== "member")
    throw new Error(full);
}
/** After removal only a new invitation lets someone back. */
export const keepOut = (db: D1Database, workspaceId: string, userId: string) =>
  keepOutStatement(db, workspaceId, userId).run();
export function keepOutStatement(
  db: D1Database,
  workspaceId: string,
  userId: string,
) {
  return db
    .prepare(
      "INSERT INTO workspace_join_request (id, organization_id, user_id, via, status, created_at) SELECT ?, organization_id, ?, 'link', 'declined', ? FROM organization_profile WHERE organization_id = ? ON CONFLICT(organization_id, user_id) DO UPDATE SET status = 'declined'",
    )
    .bind(crypto.randomUUID(), userId, Date.now(), workspaceId);
}
/** An accepted invitation settles whatever was asked before it. */
export function settleJoinRequest(
  db: D1Database,
  workspaceId: string,
  userId: string,
) {
  return db
    .prepare(
      "DELETE FROM workspace_join_request WHERE organization_id = ? AND user_id = ?",
    )
    .bind(workspaceId, userId)
    .run();
}
