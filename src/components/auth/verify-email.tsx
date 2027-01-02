import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, LoaderCircle, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { useHydrated } from "@/lib/use-hydrated";
import { AuthLayout } from "./auth-layout";

/** Shown after a password signup, and when signing in before confirming. */
export function ConfirmationSent({
  email,
  callbackURL,
  onBack,
}: {
  email: string;
  callbackURL: string;
  onBack: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  async function resend() {
    setBusy(true);
    setStatus("");
    setError("");
    try {
      const result = await authClient.sendVerificationEmail({
        email,
        callbackURL,
      });
      if (result.error) throw new Error("Not sent");
      setStatus(
        "If this account still needs confirming, a new link is coming.",
      );
    } catch {
      setError("We couldn’t send another email yet. Wait a minute and retry.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p className="auth-field-help mt-5">
        We sent a message to <strong className="break-all">{email}</strong>.
        Open it to continue, and check your spam folder too. The link expires in
        1 hour.
      </p>
      <p role="status" className="auth-field-help mt-3">
        {status}
      </p>
      <p role="alert" className="form-error">
        {error}
      </p>
      <Button
        variant="outline"
        className="mt-3 w-full"
        disabled={busy}
        onClick={resend}
      >
        {busy && <LoaderCircle size={17} className="animate-spin" />}
        Send the link again
      </Button>
      <p className="auth-mode-switch">
        <button type="button" onClick={onBack}>
          Back to sign in
        </button>
      </p>
    </>
  );
}

/** The link only opens this page, so mail scanners cannot confirm an account. */
export function VerifyEmailScreen({
  token,
  invite,
  next,
}: {
  token?: string;
  invite?: string;
  /** The page that asked for an account, already checked. */
  next?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<"ready" | "done" | "invalid">(
    token ? "ready" : "invalid",
  );
  const [error, setError] = useState("");
  const hydrated = useHydrated();
  async function confirm() {
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const result = await authClient.verifyEmail({ query: { token } });
      if (!result.error) {
        history.replaceState(null, "", "/verify-email");
        setState("done");
      } else if (result.error.status === 401) setState("invalid");
      else setError("That didn’t work yet. Wait a minute and try again.");
    } catch {
      setError("We couldn’t connect. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }
  const copy = {
    ready: {
      title: "Is this your email?",
      text: "Confirm only if you created this Funkwiz account yourself.",
    },
    done: {
      title: "Email confirmed.",
      text: "Sign in with the password you chose. Don’t recognise the account? Reset its password to make it yours.",
    },
    invalid: {
      title: "Let’s try a fresh link.",
      text: "This link is missing or has expired. Sign in with your password and we’ll send a new one.",
    },
  }[state];
  return (
    <AuthLayout>
      <div className="auth-form-card reveal-in">
        <span className="auth-welcome-icon">
          {state === "done" ? <Check size={27} /> : <Mail size={27} />}
        </span>
        <div className="eyebrow">ALMOST THERE</div>
        <h2>{copy.title}</h2>
        <p>{copy.text}</p>
        <p role="alert" className="form-error">
          {error}
        </p>
        {state === "ready" ? (
          <Button
            className="auth-submit mt-6"
            disabled={busy || !hydrated}
            onClick={confirm}
          >
            {busy ? "One moment…" : "Confirm my email"}
            {busy ? (
              <LoaderCircle size={17} className="animate-spin" />
            ) : (
              <ArrowRight size={17} />
            )}
          </Button>
        ) : (
          <Button className="auth-submit mt-6" asChild>
            {state === "done" && invite ? (
              <Link to="/accept-invite" search={{ token: invite }}>
                Continue to your invitation <ArrowRight size={17} />
              </Link>
            ) : (
              <Link to="/login" search={{ next }}>
                Go to sign in <ArrowRight size={17} />
              </Link>
            )}
          </Button>
        )}
      </div>
    </AuthLayout>
  );
}
