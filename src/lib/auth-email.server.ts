import { renderAccountEmail, type AccountEmail } from "@/emails/render.server";
import { createHash } from "node:crypto";
import { APIError } from "better-auth/api";
import { hostedMode, isTeacher, type AuthSettings } from "./auth-policy";
import { schoolEmailAllowed } from "./school-access.server";
import {
  emailConfigured,
  smtpOptions,
  type EmailProvider,
} from "./email-provider";
import { selectedEmailProvider } from "./email-settings.server";

const RECIPIENT_HOURLY_LIMIT = 5;

/** Hosted callers pass an existing account; other modes restrict who may join. */
async function accountEmailAllowed(email: string, settings: AuthSettings) {
  return hostedMode(settings) || (await schoolEmailAllowed(email, settings));
}

/** Public forms must not let anyone flood somebody else's inbox. */
async function withinRecipientLimit(settings: AuthSettings, email: string) {
  if (!hostedMode(settings) || !settings.DB) return true;
  const key = `mail:${createHash("sha256").update(email.trim().toLowerCase()).digest("hex")}`;
  const now = Date.now();
  const windowStart = now - 60 * 60_000;
  const row = await settings.DB.prepare(
    `INSERT INTO rate_limit (id, key, count, last_request) VALUES (?, ?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN rate_limit.last_request <= ? THEN 1 ELSE rate_limit.count + 1 END,
       last_request = CASE WHEN rate_limit.last_request <= ? THEN excluded.last_request ELSE rate_limit.last_request END
     WHERE rate_limit.last_request <= ? OR rate_limit.count < ?
     RETURNING count`,
  )
    .bind(
      crypto.randomUUID(),
      key,
      now,
      windowStart,
      windowStart,
      windowStart,
      RECIPIENT_HOURLY_LIMIT,
    )
    .first();
  return Boolean(row);
}

/** Sends a confirmation link, or a recovery link when the address is taken. */
export async function sendSignUpEmail(
  settings: AuthSettings,
  email: string,
  message: Extract<AccountEmail, { kind: "verify-email" | "account-exists" }>,
) {
  if (!(await withinRecipientLimit(settings, email))) return;
  try {
    const provider = await selectedEmailProvider(settings);
    if (!emailConfigured(settings, provider))
      throw new Error("Email provider is not configured");
    await deliverEmail(
      settings,
      email,
      await renderAccountEmail(message),
      provider,
      `${message.kind}:${crypto.randomUUID()}`,
    );
  } catch {
    throw new APIError("SERVICE_UNAVAILABLE", {
      message: "The email could not be sent. Please try again later.",
    });
  }
}

export async function sendResetEmail(
  settings: AuthSettings,
  email: string,
  url: string,
  token: string,
  provider?: EmailProvider | null,
) {
  if (!(await accountEmailAllowed(email, settings))) return;
  if (!(await withinRecipientLimit(settings, email))) return;
  const selected =
    provider === undefined ? await selectedEmailProvider(settings) : provider;
  try {
    if (!emailConfigured(settings, selected))
      throw new Error("Email provider is not configured");
    const target = new URL(url);
    if (
      target.origin !== new URL(settings.BETTER_AUTH_URL!).origin ||
      target.pathname !== "/reset-password"
    )
      throw new Error("Invalid reset destination");
    const content = await renderAccountEmail({
      kind: "password-reset",
      resetUrl: target.href,
    });
    await deliverEmail(settings, email, content, selected, token);
  } catch {
    throw new APIError("SERVICE_UNAVAILABLE", {
      message: isTeacher(email, settings)
        ? "The reset email could not be sent. Try again later or use your private setup code."
        : "The reset email could not be sent. Try again later or ask your installation owner to check email delivery.",
    });
  }
}

async function deliverEmail(
  settings: AuthSettings,
  email: string,
  content: Awaited<ReturnType<typeof renderAccountEmail>>,
  selected: EmailProvider | null,
  idempotency: string,
) {
  const message = {
    from: settings.AUTH_EMAIL_FROM!.trim(),
    to: [email],
    ...content,
  };
  switch (selected) {
    case "resend": {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${settings.RESEND_API_KEY!.trim()}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `fun-quiz-reset/${createHash("sha256").update(idempotency).digest("hex")}`,
        },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify(message),
      });
      if (!response.ok) throw new Error("Delivery rejected");
      break;
    }
    case "cloudflare":
      await settings.EMAIL!.send(message);
      break;
    case "smtp": {
      const { createTransport } = await import("nodemailer");
      const transport = createTransport(smtpOptions(settings)!);
      try {
        const result = await transport.sendMail(message);
        if (!result.accepted?.length || result.rejected?.length)
          throw new Error("Delivery rejected");
      } finally {
        transport.close();
      }
      break;
    }
    default:
      throw new Error("Choose an email provider");
  }
}

export async function sendWorkspaceInvitation(
  settings: AuthSettings,
  email: string,
  invitationUrl: string,
  workspace: string,
  inviter: string,
) {
  const url = new URL(invitationUrl);
  if (
    url.origin !== new URL(settings.BETTER_AUTH_URL!).origin ||
    url.pathname !== "/accept-invite"
  )
    throw new Error("Invalid invitation destination.");
  const provider = await selectedEmailProvider(settings);
  if (!emailConfigured(settings, provider))
    throw new Error("Email delivery is unavailable.");
  const content = await renderAccountEmail({
    kind: "workspace-invitation",
    invitationUrl: url.href,
    workspace,
    inviter,
  });
  await deliverEmail(
    settings,
    email,
    content,
    provider,
    `invite:${crypto.randomUUID()}`,
  );
}
// Account changes must succeed even if a notification provider is unavailable.
// Never include passwords, setup codes, reset tokens, or provider errors in logs.
export async function sendAccountNotification(
  settings: AuthSettings,
  recipient: { email: string; name?: string },
  kind: "welcome" | "password-changed",
) {
  if (!(await accountEmailAllowed(recipient.email, settings))) return;
  try {
    const provider = await selectedEmailProvider(settings);
    if (!emailConfigured(settings, provider)) return;
    const origin = new URL(settings.BETTER_AUTH_URL!).origin;
    const notification: AccountEmail =
      kind === "welcome"
        ? {
            kind,
            name: recipient.name || "teacher",
            workspaceUrl: origin,
            setupCodeRecovery:
              !hostedMode(settings) && isTeacher(recipient.email, settings),
            hosted: hostedMode(settings),
          }
        : {
            kind,
            recoveryUrl: `${origin}/forgot-password`,
            hosted: hostedMode(settings),
          };
    const content = await renderAccountEmail(notification);
    await deliverEmail(
      settings,
      recipient.email,
      content,
      provider,
      `${kind}:${crypto.randomUUID()}`,
    );
  } catch {
    console.warn("Funkwiz account notification could not be delivered.");
  }
}
