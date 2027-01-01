import {
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  or,
} from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";
import { liveSession, workspaceAudit } from "@/db/schema";
import { canManageMembers } from "@/lib/workspace-policy";

export const RECENT_GAMES = 6;
export const GAMES_PER_PAGE = 12;

type Database = ReturnType<typeof drizzle<Record<string, unknown>>>;
type Scope = {
  user: { id: string };
  workspaceId: string | null;
  role: string | null;
};

/** One page of the games this teacher may see, newest first. */
export async function gamesPage(
  db: Database,
  scope: Scope,
  { page, size }: { page: number; size: number },
  now = new Date(),
) {
  const inWorkspace = scope.workspaceId
    ? eq(liveSession.workspaceId, scope.workspaceId)
    : isNull(liveSession.workspaceId);
  const own = eq(liveSession.ownerId, scope.user.id);
  const visible = and(
    inWorkspace,
    // Workspace managers also see finished reports, never others' open games.
    scope.workspaceId && canManageMembers(scope.role)
      ? or(own, isNotNull(liveSession.report))
      : own,
  );
  const [totals, open] = await Promise.all([
    db.select({ value: count() }).from(liveSession).where(visible).get(),
    db
      .select({ value: count() })
      .from(liveSession)
      .where(
        and(
          inWorkspace,
          own,
          inArray(liveSession.status, ["lobby", "active"]),
          gt(liveSession.expiresAt, now),
        ),
      )
      .get(),
  ]);
  const total = totals?.value ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, page), pageCount);
  const rows = await db
    .select({
      id: liveSession.id,
      code: liveSession.code,
      title: liveSession.title,
      status: liveSession.status,
      createdAt: liveSession.createdAt,
      expiresAt: liveSession.expiresAt,
    })
    .from(liveSession)
    .where(visible)
    .orderBy(desc(liveSession.createdAt), desc(liveSession.id))
    .limit(size)
    .offset((current - 1) * size);
  return {
    games: rows.map(({ expiresAt, createdAt, ...row }) => ({
      ...row,
      createdAt: createdAt.toISOString(),
      expired: expiresAt <= now,
    })),
    total,
    open: open?.value ?? 0,
    page: current,
    pageCount,
  };
}
/** The reports this teacher may open and delete. */
export function reportAccess(scope: Scope, id: string) {
  return and(
    eq(liveSession.id, id),
    isNotNull(liveSession.report),
    scope.workspaceId
      ? eq(liveSession.workspaceId, scope.workspaceId)
      : isNull(liveSession.workspaceId),
    scope.workspaceId && canManageMembers(scope.role)
      ? undefined
      : eq(liveSession.ownerId, scope.user.id),
  );
}
/** Deletes a report and the live room it came from. */
export async function deleteReport(
  db: Database,
  scope: Scope,
  id: string,
  discardRoom: (code: string, sessionId: string) => Promise<void>,
) {
  const game = await db
    .select({ code: liveSession.code })
    .from(liveSession)
    .where(reportAccess(scope, id))
    .get();
  if (!game) return false;
  // First, because a failure here leaves the report in place to try again.
  await discardRoom(game.code, id);
  const remove = db.delete(liveSession).where(reportAccess(scope, id));
  if (scope.workspaceId)
    await db.batch([
      remove,
      db.insert(workspaceAudit).values({
        id: crypto.randomUUID(),
        workspaceId: scope.workspaceId,
        actorId: scope.user.id,
        action: "report.deleted",
        subjectId: id,
        createdAt: new Date(),
      }),
    ]);
  else await remove;
  return true;
}
export type GamesPage = Awaited<ReturnType<typeof gamesPage>>;
