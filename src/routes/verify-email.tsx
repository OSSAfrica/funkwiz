import { createFileRoute } from "@tanstack/react-router";
import { VerifyEmailScreen } from "@/components/auth/verify-email";
import { returnTo } from "@/lib/return-to";
import { socialHead } from "@/lib/social";

export const Route = createFileRoute("/verify-email")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { token?: string; invite?: string; next?: string } => ({
    next: returnTo(search.next),
    token:
      typeof search.token === "string" &&
      /^[A-Za-z0-9_.-]{16,1024}$/.test(search.token)
        ? search.token
        : undefined,
    invite:
      typeof search.invite === "string" &&
      /^[A-Za-z0-9_-]{43}$/.test(search.invite)
        ? search.invite
        : undefined,
  }),
  head: ({ match }) => {
    const head = socialHead("verify", match.context.siteOrigin);
    return {
      ...head,
      meta: [...head.meta, { name: "referrer", content: "no-referrer" }],
    };
  },
  headers: () => ({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  }),
  component: VerifyEmailRoute,
});
function VerifyEmailRoute() {
  return <VerifyEmailScreen {...Route.useSearch()} />;
}
