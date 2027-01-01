import { socialHead } from "@/lib/social";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { getLoginOptions, getTeacher } from "@/lib/auth.functions";
import {
  SignInScreen,
  type OAuthError,
} from "@/components/auth/sign-in-screen";

/** Provider errors become one of our own messages; raw text is never shown. */
function oauthErrorFrom(value: unknown): OAuthError | undefined {
  if (!value) return undefined;
  if (value === "account_not_linked" || value === "unlinked") return "unlinked";
  if (value === "email_not_verified" || value === "unverified")
    return "unverified";
  return "failed";
}

export const Route = createFileRoute("/login")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { error?: OAuthError } => ({
    error: oauthErrorFrom(search.error),
  }),
  beforeLoad: async () => {
    if (await getTeacher()) throw redirect({ to: "/" });
  },
  loader: () => getLoginOptions(),
  head: ({ match }) => socialHead("teacher", match.context.siteOrigin),
  component: Login,
});
function Login() {
  const options = Route.useLoaderData();
  const { error } = Route.useSearch();
  return <SignInScreen options={options} oauthError={error} />;
}
