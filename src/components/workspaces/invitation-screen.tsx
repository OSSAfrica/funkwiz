import { useState, type FormEvent } from "react";
import { Link, useRouter } from "@tanstack/react-router";
import { ArrowRight, Users } from "lucide-react";
import { AuthLayout } from "@/components/auth/auth-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { endSession } from "@/lib/sign-out";
import { authClient } from "@/lib/auth-client";
import { ProviderButtons } from "@/components/auth/provider-buttons";
import { ConfirmationSent } from "@/components/auth/verify-email";
import { useHydrated } from "@/lib/use-hydrated";
import {
  acceptWorkspaceInvitation,
  type getWorkspaceInvitation,
} from "@/lib/workspaces.functions";

export function WorkspaceInvitationScreen({
  invitation,
  teacher,
  token,
  googleEnabled,
  githubEnabled,
  passwordEnabled,
  hosted,
}: {
  invitation: Awaited<ReturnType<typeof getWorkspaceInvitation>>;
  teacher: { email: string; name: string } | null;
  token: string;
  googleEnabled: boolean;
  githubEnabled: boolean;
  passwordEnabled: boolean;
  hosted: boolean;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  // Hosted never reveals whether an address is registered, so people choose.
  const [returning, setReturning] = useState(
    hosted || Boolean(invitation?.registered),
  );
  async function accept() {
    await acceptWorkspaceInvitation({ data: token });
    history.replaceState(null, "", "/accept-invite");
    await router.navigate({ to: "/" });
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!invitation) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      if (!teacher) {
        const password = String(fields.get("password") ?? "");
        const result = returning
          ? await authClient.signIn.email({
              email: invitation.email,
              password,
              callbackURL: location.href,
            })
          : await authClient.signUp.email(
              {
                email: invitation.email,
                password,
                name: String(fields.get("name") ?? "").trim(),
                callbackURL: location.href,
              },
              { headers: { "x-workspace-invitation": token } },
            );
        if (
          result.error?.code === "EMAIL_NOT_VERIFIED" ||
          (hosted && !returning && !result.error)
        ) {
          setConfirming(true);
          return;
        }
        if (result.error)
          throw new Error(result.error.message || "Sign-in did not complete.");
      }
      await accept();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The invitation could not be accepted. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <AuthLayout>
      <div className="auth-form-card reveal-in">
        <div className="auth-card-copy">
          <span className="eyebrow">GOOD QUESTIONS. GREAT COMPANY.</span>
          <h2>
            {invitation
              ? `Join ${invitation.workspace}`
              : "A fresh invitation, please."}
          </h2>
          <p>
            {invitation
              ? "A place for your team’s next aha! moment."
              : "This invitation is expired, revoked or already used. Ask a workspace Admin for a new link."}
          </p>
        </div>
        {!invitation ? (
          <Link to="/login" search={{}} className="text-primary underline">
            Back to sign in
          </Link>
        ) : (
          <>
            <div className="mb-5 rounded-xl bg-secondary/60 p-4 text-sm">
              <Users size={20} className="mb-2" />
              <p>
                You’re invited as{" "}
                {invitation.role === "admin" ? "an Admin" : "a Teacher"} using{" "}
                <strong className="break-all">{invitation.email}</strong>.
              </p>
              <p className="mt-2">
                {hosted
                  ? "Use this email address to sign in or create a free account."
                  : invitation.registered
                    ? "Sign in to accept this invitation. No setup code is needed."
                    : "This invitation link authorizes your signup. You do not need an administrator setup code."}
              </p>
              <p className="mt-2">
                Drafts stay private until shared. Workspace Admins and Owners
                can view all reports in this workspace.
              </p>
            </div>
            {confirming ? (
              <ConfirmationSent
                email={invitation.email}
                callbackURL={location.href}
                onBack={() => {
                  setConfirming(false);
                  setReturning(true);
                }}
              />
            ) : teacher && teacher.email !== invitation.email ? (
              <div className="space-y-3">
                <p>Sign out of {teacher.email} and use the invited account.</p>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    await endSession();
                    await router.invalidate();
                  }}
                >
                  Sign out
                </Button>
              </div>
            ) : (
              (teacher || passwordEnabled) && (
                <form onSubmit={submit} className="space-y-4">
                  <fieldset disabled={busy || !hydrated} className="space-y-4">
                    {!teacher && (
                      <>
                        {!returning && (
                          <div className="space-y-2">
                            <Label htmlFor="invited-name">Your name</Label>
                            <Input
                              id="invited-name"
                              name="name"
                              required
                              maxLength={100}
                              autoComplete="name"
                            />
                          </div>
                        )}
                        <div className="space-y-2">
                          <Label htmlFor="invited-password">
                            {returning ? "Password" : "Choose a password"}
                          </Label>
                          <Input
                            id="invited-password"
                            type="password"
                            name="password"
                            required
                            minLength={returning ? undefined : 12}
                            maxLength={128}
                            autoComplete={
                              returning ? "current-password" : "new-password"
                            }
                          />
                        </div>
                      </>
                    )}
                    <Button type="submit" className="w-full">
                      {busy
                        ? "Joining…"
                        : teacher
                          ? "Accept invitation"
                          : returning
                            ? "Sign in and join workspace"
                            : "Create account and join workspace"}
                      <ArrowRight size={17} />
                    </Button>
                  </fieldset>
                </form>
              )
            )}
            {hosted && !teacher && !confirming && passwordEnabled && (
              <p className="auth-mode-switch">
                {returning ? "New to Funkwiz?" : "Already have an account?"}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setReturning(!returning);
                    setError("");
                  }}
                >
                  {returning ? "Create a free account" : "Sign in"}
                </button>
              </p>
            )}
            {!teacher && !confirming && (
              <ProviderButtons
                google={googleEnabled}
                github={githubEnabled}
                disabled={busy || !hydrated}
                callbackURL={() => location.href}
                suffix={hosted ? " and join workspace" : ""}
                onBusy={setBusy}
                onError={setError}
              />
            )}
            {error && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {error}
              </p>
            )}
          </>
        )}
      </div>
    </AuthLayout>
  );
}
