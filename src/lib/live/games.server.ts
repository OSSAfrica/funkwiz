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
import { liveSession } from "@/db/schema";
import { canManageMembers } from "@/lib/workspace-policy";

export const RECENT_GAMES = 6;
export const GAMES_PER_PAGE = 12;

type Scope = {
  user: { id: string };
  workspaceId: string | null;
  role: string | null;
};

/** One page of the games this teacher may see, newest first. */
export async function gamesPage(
  db: ReturnType<typeof drizzle<Record<string, unknown>>>,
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
export type GamesPage = Awaited<ReturnType<typeof gamesPage>>;
