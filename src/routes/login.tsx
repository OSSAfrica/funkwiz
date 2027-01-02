import { socialHead } from "@/lib/social";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { getLoginOptions, getTeacher } from "@/lib/auth.functions";
import { returnTo } from "@/lib/return-to";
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
  ): { error?: OAuthError; create?: boolean; next?: string } => ({
    error: oauthErrorFrom(search.error),
    // The homepage links straight to the new-account form.
    create: search.create === true || undefined,
    next: returnTo(search.next),
  }),
  beforeLoad: async ({ search }) => {
    if (await getTeacher()) throw redirect({ href: search.next ?? "/" });
  },
  loader: () => getLoginOptions(),
  head: ({ match }) => socialHead("teacher", match.context.siteOrigin),
  component: Login,
});
function Login() {
  const options = Route.useLoaderData();
  const { error, create, next } = Route.useSearch();
  return (
    <SignInScreen
      options={options}
      oauthError={error}
      next={next}
      creating={create && options.hosted}
    />
  );
}
