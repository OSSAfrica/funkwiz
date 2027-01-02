import { createFileRoute, notFound } from "@tanstack/react-router";
import { AllowScreen } from "@/components/ai-apps/allow-screen";
import { getAiAppsState } from "@/lib/ai-apps/ai-apps.functions";
import { socialHead } from "@/lib/social";

/** Where a teacher lets an app such as Claude into their account, or doesn't. */
export const Route = createFileRoute("/connect")({
  validateSearch: (search: Record<string, unknown>): { request?: string } => ({
    request: typeof search.request === "string" ? search.request : undefined,
  }),
  loader: async () => {
    const state = await getAiAppsState();
    if (!state.enabled) throw notFound();
    return state;
  },
  head: ({ match }) => {
    const head = socialHead("connect", match.context.siteOrigin);
    return {
      ...head,
      meta: [...head.meta, { name: "referrer", content: "no-referrer" }],
    };
  },
  headers: () => ({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    // Nobody may put the Allow button inside a page of their own.
    "Content-Security-Policy": "frame-ancestors 'none'",
    "X-Frame-Options": "DENY",
  }),
  component: Connect,
});
function Connect() {
  const { request = "" } = Route.useSearch();
  const { teacher, spaces, active } = Route.useLoaderData();
  return (
    <AllowScreen
      asked={request}
      teacher={teacher}
      spaces={spaces}
      active={active}
    />
  );
}
