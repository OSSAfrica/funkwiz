import handler from "@tanstack/react-start/server-entry";
import { aiAppDiscovery } from "./lib/ai-apps/server";
import { closeDueOrganizations } from "./lib/organization-control.server";
import { handleLiveRequest } from "./server/live-api";
export { GameRoom, JoinLimiter } from "./server/game-room";

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname.startsWith("/api/live/"))
      return handleLiveRequest(request, env);
    return (await aiAppDiscovery(request)) ?? handler.fetch(request);
  },
  /** Every hour, deletes schools whose waiting period has ended. */
  async scheduled(_controller, env) {
    await closeDueOrganizations(env.DB, (code, sessionId) =>
      env.LIVE_ROOMS.getByName(code).discard(sessionId),
    );
  },
} satisfies ExportedHandler<Env>;
