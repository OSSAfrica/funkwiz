import { useState } from "react";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { ArrowRight, BadgeCheck, Users } from "lucide-react";
import { AuthLayout } from "@/components/auth/auth-layout";
import { Button } from "@/components/ui/button";
import { getTeacher } from "@/lib/auth.functions";
import { getJoinLink, joinByLink } from "@/lib/organizations.functions";
import { endSession } from "@/lib/sign-out";
import { socialHead } from "@/lib/social";
import { useHydrated } from "@/lib/use-hydrated";

export const Route = createFileRoute("/join-team")({
  validateSearch: (search: Record<string, unknown>): { token?: string } => ({
    token:
      typeof search.token === "string" &&
      /^[A-Za-z0-9_-]{43}$/.test(search.token)
        ? search.token
        : undefined,
  }),
  loaderDeps: ({ search }) => ({ token: search.token }),
  loader: async ({ deps }) => {
    const [team, teacher] = await Promise.all([
      deps.token ? getJoinLink({ data: deps.token }) : null,
      getTeacher(),
    ]);
    return { team, teacher };
  },
  head: ({ match }) => {
    const head = socialHead("organization", match.context.siteOrigin);
    return {
      ...head,
      meta: [...head.meta, { name: "referrer", content: "no-referrer" }],
    };
  },
  headers: () => ({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  }),
  component: JoinTeam,
});

function JoinTeam() {
  const { team, teacher } = Route.useLoaderData();
  const { token = "" } = Route.useSearch();
  const router = useRouter();
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const next = `/join-team?token=${token}`;
  async function join() {
    setBusy(true);
    setError("");
    try {
      const { standing } = await joinByLink({ data: token });
      await router.invalidate();
      if (standing === "member") await router.navigate({ to: "/" });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "That didn’t work yet. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <AuthLayout>
      <div className="auth-form-card reveal-in">
        <span className="auth-welcome-icon">
          <Users size={27} />
        </span>
        <div className="eyebrow">GOOD QUESTIONS. GREAT COMPANY.</div>
        <h2>{team ? `Join ${team.name}` : "This join link has ended."}</h2>
        {!team ? (
          <p>Ask an Admin at your school or organization for a new one.</p>
        ) : (
          <>
            <p>
              {team.verifiedDomain ? (
                <>
                  <BadgeCheck
                    size={17}
                    className="mr-1 inline text-primary"
                    aria-hidden="true"
                  />
                  Verified owner of <strong>{team.verifiedDomain}</strong>.
                </>
              ) : (
                `Funkwiz hasn’t verified this ${team.kind}. Join only if you know who sent the link.`
              )}
            </p>
            <div className="my-5 rounded-xl bg-secondary/60 p-4 text-sm">
              Your drafts stay private until you share them. Admins and Owners
              can see your name, your email address and reports of games you
              host in this workspace.
            </div>
            {!teacher ? (
              <div className="space-y-3">
                <Button className="auth-submit" asChild>
                  <Link to="/login" search={{ create: true, next }}>
                    Create a free account <ArrowRight size={17} />
                  </Link>
                </Button>
                <Button variant="outline" className="w-full" asChild>
                  <Link to="/login" search={{ next }}>
                    I already have an account
                  </Link>
                </Button>
              </div>
            ) : team.standing === "member" ? (
              <Button className="auth-submit" asChild>
                <Link to="/">
                  You’re already a member <ArrowRight size={17} />
                </Link>
              </Button>
            ) : team.standing === "pending" ? (
              <p role="status">
                <strong>Request sent.</strong> An Admin will answer it. You’ll
                then find {team.name} in your workspace list.
              </p>
            ) : team.standing === "paused" ? (
              <p role="status">
                Your access to {team.name} is paused. Ask an Admin there to let
                you back in.
              </p>
            ) : team.standing === "declined" ? (
              <p role="status">
                You can’t join with this link. Ask an Admin to invite you by
                email.
              </p>
            ) : (
              <>
                <Button
                  className="auth-submit"
                  disabled={busy || !hydrated}
                  onClick={join}
                >
                  {busy
                    ? "One moment…"
                    : team.approval
                      ? "Ask to join"
                      : "Join now"}
                  {!busy && <ArrowRight size={17} />}
                </Button>
                <p className="auth-mode-switch">
                  Joining as {teacher.email}.
                  <button
                    type="button"
                    disabled={busy || !hydrated}
                    onClick={async () => {
                      await endSession();
                      await router.invalidate();
                    }}
                  >
                    Use another account
                  </button>
                </p>
              </>
            )}
            <p role="alert" className="form-error">
              {error}
            </p>
          </>
        )}
        {teacher && (
          <p className="auth-mode-switch">
            <Link to="/">Back to my library</Link>
          </p>
        )}
      </div>
    </AuthLayout>
  );
}
