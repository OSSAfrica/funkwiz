import { accountCopy } from "./account-copy";
import { useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Mail,
} from "lucide-react";
import { Link, useRouter } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthLayout } from "./auth-layout";
import { useHydrated } from "@/lib/use-hydrated";
import { authClient } from "@/lib/auth-client";
import { ProviderButtons } from "./provider-buttons";
import { Turnstile, waitForCheck } from "./turnstile";
import { ConfirmationSent } from "./verify-email";

export type OAuthError = "failed" | "unlinked" | "unverified";
const oauthErrors: Record<OAuthError, string> = {
  failed: "Sign-in did not complete. Please try again.",
  unlinked:
    "This email already has an account that was never confirmed. Use “Forgot your password?” to claim it, then try again.",
  unverified:
    "Your provider has not verified this email address. Verify it there, or sign up with a password.",
};

type LoginOptions = {
  school?: boolean;
  hosted?: boolean;
  configured: boolean;
  googleEnabled: boolean;
  githubEnabled: boolean;
  passwordEnabled: boolean;
  registrationOpen: boolean;
  turnstileSiteKey?: string;
  legal?: boolean;
};
export function SignInScreen({
  options,
  oauthError,
  creating = false,
  next = "/",
}: {
  options: LoginOptions;
  oauthError?: OAuthError;
  creating?: boolean;
  /** The page that asked for signing in, already checked. */
  next?: string;
}) {
  const copy = accountCopy(Boolean(options.school), Boolean(options.hosted));
  const [setup, setSetup] = useState(
    creating && options.registrationOpen && options.passwordEnabled,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(
    oauthError
      ? options.hosted
        ? oauthErrors[oauthError]
        : "Google sign-in did not complete. Try again with your teacher account, or use your password."
      : "",
  );
  const [confirming, setConfirming] = useState("");
  const [check, setCheck] = useState({ token: "", attempt: 0 });
  const hosted = Boolean(options.hosted);
  const router = useRouter();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get("email")).trim().toLowerCase();
    const password = String(fields.get("password"));
    const checked = setup && Boolean(options.turnstileSiteKey);
    if (checked && !check.token) {
      setError(waitForCheck);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = setup
        ? await authClient.signUp.email(
            {
              email,
              password,
              name: String(fields.get("name")).trim(),
              callbackURL: `${location.origin}${next}`,
            },
            hosted
              ? checked
                ? { headers: { "x-captcha-response": check.token } }
                : undefined
              : {
                  headers: {
                    "x-teacher-setup-code": String(fields.get("code")).trim(),
                  },
                },
          )
        : await authClient.signIn.email({
            email,
            password,
            callbackURL: `${location.origin}${next}`,
          });
      if (result.error) {
        if (result.error.code === "EMAIL_NOT_VERIFIED") {
          setConfirming(email);
          return;
        }
        setError(
          result.error.message || "Sign-in did not complete. Please try again.",
        );
        return;
      }
      if (hosted && setup) {
        setConfirming(email);
        return;
      }
      await router.navigate({ href: next });
    } catch {
      setError(
        "We couldn’t connect. Please check your connection and try again.",
      );
    } finally {
      setBusy(false);
      if (checked)
        setCheck(({ attempt }) => ({ token: "", attempt: attempt + 1 }));
    }
  }
  if (confirming)
    return (
      <AuthLayout>
        <div className="auth-form-card reveal-in">
          <span className="auth-welcome-icon">
            <Mail size={27} />
          </span>
          <div className="eyebrow">ALMOST THERE</div>
          <h2>Check your inbox.</h2>
          <ConfirmationSent
            email={confirming}
            callbackURL={`${location.origin}${next}`}
            onBack={() => {
              setConfirming("");
              setSetup(false);
            }}
          />
        </div>
      </AuthLayout>
    );
  const providers = options.googleEnabled || options.githubEnabled;
  return (
    <AuthLayout>
      <div className="auth-form-card reveal-in">
        <span className="auth-welcome-icon">
          {setup ? <KeyRound size={27} /> : <LockKeyhole size={27} />}
        </span>
        <div className="eyebrow">{copy.eyebrow}</div>
        <h2>{setup ? copy.setupHeading : copy.signInHeading}</h2>
        <p>{setup ? copy.setupDescription : copy.signInDescription}</p>
        {!options.configured ? (
          <div className="auth-setup-note">
            <strong>
              {options.hosted
                ? "Sign-in is not configured yet."
                : "Your workspace needs its first setup."}
            </strong>
            <p>
              {options.hosted
                ? "The hosted service is being prepared. Please try again later."
                : "Configure the teacher email, authentication URL, and private secrets on the server, then restart the app."}
            </p>
          </div>
        ) : (
          <>
            <ProviderButtons
              google={options.googleEnabled}
              github={options.githubEnabled}
              disabled={busy}
              callbackURL={() => `${location.origin}${next}`}
              onBusy={setBusy}
              onError={setError}
            />
            {providers && options.passwordEnabled && (
              <div className="auth-divider">
                <span>or use your email</span>
              </div>
            )}
            {!options.passwordEnabled && error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            {options.passwordEnabled && (
              <form onSubmit={submit} className="auth-form" aria-busy={busy}>
                <CredentialFields
                  setup={setup}
                  school={Boolean(options.school)}
                  hosted={hosted}
                  busy={busy}
                  error={error}
                  securityCheck={
                    setup && options.turnstileSiteKey ? (
                      <Turnstile
                        key={check.attempt}
                        siteKey={options.turnstileSiteKey}
                        onToken={(token) =>
                          setCheck((current) => ({ ...current, token }))
                        }
                      />
                    ) : null
                  }
                />
              </form>
            )}
            {!setup && options.passwordEnabled && (
              <p className="auth-mode-switch">
                <Link to="/forgot-password">Forgot your password?</Link>
              </p>
            )}
            {options.registrationOpen && options.passwordEnabled && (
              <p className="auth-mode-switch">
                {setup ? "Already have your account?" : "First time here?"}
                <button
                  disabled={busy}
                  onClick={() => {
                    setSetup(!setup);
                    setError("");
                  }}
                >
                  {setup ? "Sign in" : copy.setupLink}
                </button>
              </p>
            )}
            <AccountSetupNotes
              setup={setup}
              school={Boolean(options.school) && !hosted}
              googleSetup={
                !options.hosted &&
                options.googleEnabled &&
                options.registrationOpen
              }
            />
            {options.legal && (
              <p className="auth-private-note">
                <span>
                  By continuing, you agree to the{" "}
                  <Link to="/terms" className="underline">
                    Terms
                  </Link>{" "}
                  and have read the{" "}
                  <Link to="/privacy" className="underline">
                    Privacy notice
                  </Link>
                  .
                </span>
              </p>
            )}
            {!setup && (
              <p className="auth-private-note">
                <LockKeyhole size={13} />
                {copy.signInNote}
              </p>
            )}
          </>
        )}
      </div>
    </AuthLayout>
  );
}

function CredentialFields({
  setup,
  school,
  hosted,
  busy,
  error,
  securityCheck,
}: {
  setup: boolean;
  school: boolean;
  hosted: boolean;
  busy: boolean;
  error: string;
  securityCheck: ReactNode;
}) {
  const copy = accountCopy(school, hosted);
  const [visible, setVisible] = useState(false);
  const hydrated = useHydrated();
  return (
    <fieldset disabled={busy || !hydrated} className="space-y-4 min-w-0">
      {setup && (
        <div className="space-y-2">
          <Label htmlFor="teacher-name">Your name</Label>
          <Input
            id="teacher-name"
            name="name"
            autoComplete="name"
            required
            maxLength={100}
            placeholder="What should we call you?"
          />
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor="teacher-email">Email address</Label>
        <Input
          id="teacher-email"
          name="email"
          type="email"
          autoComplete="username"
          required
          placeholder="Enter your email address"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="teacher-password">Password</Label>
        <div className="password-input">
          <Input
            id="teacher-password"
            name="password"
            type={visible ? "text" : "password"}
            autoComplete={setup ? "new-password" : "current-password"}
            required
            minLength={setup ? 12 : 1}
            maxLength={128}
            placeholder={
              setup ? "At least 12 characters" : "Your secret ingredient"
            }
          />
          <button
            type="button"
            aria-label={visible ? "Hide password" : "Show password"}
            onClick={() => setVisible(!visible)}
          >
            {visible ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
      </div>
      {setup && !hosted && (
        <div className="space-y-2">
          <Label htmlFor="teacher-setup-code">{copy.codeLabel}</Label>
          <Input
            id="teacher-setup-code"
            name="code"
            type="password"
            autoComplete="off"
            required
            placeholder={copy.codePlaceholder}
          />
          <p className="auth-field-help">{copy.codeHelp}</p>
        </div>
      )}
      {securityCheck}
      <p role="alert" className="form-error">
        {error}
      </p>
      <Button className="auth-submit" type="submit">
        {busy ? <LoaderCircle size={18} className="animate-spin" /> : null}
        {busy ? "One moment…" : setup ? copy.createButton : "Let’s go"}
        {!busy && <ArrowRight size={17} />}
      </Button>
    </fieldset>
  );
}

function AccountSetupNotes({
  setup,
  school,
  googleSetup,
}: {
  setup: boolean;
  school: boolean;
  googleSetup: boolean;
}) {
  return (
    <>
      {setup && school && (
        <p className="auth-private-note">
          Invited teachers use their invitation link instead. Do not ask your
          administrator to share this setup code.
        </p>
      )}
      {googleSetup && (
        <p className="auth-private-note">
          Google setup uses the verified email chosen during deployment. The
          private code is required for the email/password setup form.
        </p>
      )}
    </>
  );
}
