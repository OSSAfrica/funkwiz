import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { liveSession } from "@/db/schema";
import { database } from "@/lib/auth.server";
import { requireWorkspace, workspaceScope } from "@/lib/workspace.server";
import {
  GAMES_PER_PAGE,
  RECENT_GAMES,
  deleteReport,
  gamesPage,
  reportAccess,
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
const reportId = (value: unknown) => z.string().min(1).max(100).parse(value);
export const readGameReport = createServerFn({ method: "GET" })
  .validator(reportId)
  .handler(async ({ data }) => {
    const scope = await workspaceScope(getRequestHeaders());
    if (scope.school && !scope.workspaceId) return null;
    const teacher = scope.user;
    const row = await database()
      .select({ report: liveSession.report, ownerId: liveSession.ownerId })
      .from(liveSession)
      .where(reportAccess(scope, data))
      .get();
    if (!row?.report) return null;
    return row.ownerId === teacher.id
      ? row.report
      : {
          ...row.report,
          questions: row.report.questions.filter((question) => question.asked),
        };
  });
export const deleteGameReport = createServerFn({ method: "POST" })
  .validator(reportId)
  .handler(async ({ data }) => {
    const scope = await requireWorkspace(getRequestHeaders());
    const deleted = await deleteReport(database(), scope, data, (code, id) =>
      env.LIVE_ROOMS.getByName(code).discard(id),
    );
    if (!deleted) throw new Error("This report is unavailable.");
    return { success: true };
  });
