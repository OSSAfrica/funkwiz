import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { liveSession } from "@/db/schema";
import { database } from "@/lib/auth.server";
import { workspaceScope } from "@/lib/workspace.server";
import { canManageMembers } from "@/lib/workspace-policy";
import {
  GAMES_PER_PAGE,
  RECENT_GAMES,
  gamesPage,
  type GamesPage,
} from "./games.server";

const noGames: GamesPage = {
  games: [],
  total: 0,
  open: 0,
  page: 1,
  pageCount: 1,
};
async function scopedGames(page: number, size: number) {
  const scope = await workspaceScope(getRequestHeaders());
  if (scope.school && !scope.workspaceId) return noGames;
  return gamesPage(database(), scope, { page, size });
}
export const listRecentGames = createServerFn({ method: "GET" }).handler(() =>
  scopedGames(1, RECENT_GAMES),
);
export const listGames = createServerFn({ method: "GET" })
  .validator((value: unknown) =>
    z.object({ page: z.number().int().min(1).max(100_000) }).parse(value),
  )
  .handler(({ data }) => scopedGames(data.page, GAMES_PER_PAGE));
export const readGameReport = createServerFn({ method: "GET" })
  .validator((id: unknown) => {
    if (typeof id !== "string" || id.length > 100)
      throw new Error("Invalid report.");
    return id;
  })
  .handler(async ({ data }) => {
    const scope = await workspaceScope(getRequestHeaders());
    if (scope.school && !scope.workspaceId) return null;
    const teacher = scope.user;
    const row = await database()
      .select({ report: liveSession.report, ownerId: liveSession.ownerId })
      .from(liveSession)
      .where(
        and(
          eq(liveSession.id, data),
          scope.workspaceId
            ? eq(liveSession.workspaceId, scope.workspaceId)
            : isNull(liveSession.workspaceId),
          scope.workspaceId && canManageMembers(scope.role)
            ? undefined
            : eq(liveSession.ownerId, teacher.id),
        ),
      )
      .get();
    if (!row?.report) return null;
    return row.ownerId === teacher.id
      ? row.report
      : {
          ...row.report,
          questions: row.report.questions.filter((question) => question.asked),
        };
  });
