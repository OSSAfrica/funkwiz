import { emailConfigured, type EmailProviderSettings } from "./email-provider";
import { classroomOrigin, type ClassroomSettings } from "./classroom-policy";
/** Server configuration only. Never return this object to a browser. */
export type AuthSettings = EmailProviderSettings &
  ClassroomSettings & {
    FUNKWIZ_MODE?: string;
    AI_APPS_ENABLED?: string;
    DB?: D1Database;
    BETTER_AUTH_URL?: string;
    BETTER_AUTH_SECRET?: string;
    TEACHER_EMAIL?: string;
    TEACHER_SETUP_TOKEN?: string;
    GOOGLE_CLIENT_ID?: string;
    GOOGLE_CLIENT_SECRET?: string;
    GITHUB_CLIENT_ID?: string;
    GITHUB_CLIENT_SECRET?: string;
    TURNSTILE_SITE_KEY?: string;
    TURNSTILE_SECRET_KEY?: string;
    LEGAL_OPERATOR_NAME?: string;
    LEGAL_CONTACT_EMAIL?: string;
    RESEND_API_KEY?: string;
    AUTH_EMAIL_FROM?: string;
  };
export function schoolMode(settings: AuthSettings) {
  return settings.FUNKWIZ_MODE === "school";
}
export function hostedMode(settings: AuthSettings) {
  return settings.FUNKWIZ_MODE === "hosted";
}
export function workspaceMode(settings: AuthSettings) {
  return schoolMode(settings) || hostedMode(settings);
}
/** AI apps can connect to the hosted service. Other installations choose it. */
export function aiAppsEnabled(settings: AuthSettings) {
  return (
    settings.AI_APPS_ENABLED === "true" ||
    (hostedMode(settings) && settings.AI_APPS_ENABLED !== "false")
  );
}
export function teacherEmail(settings: AuthSettings) {
  return settings.TEACHER_EMAIL?.trim().toLowerCase() ?? "";
}
export function isTeacher(email: string | undefined, settings: AuthSettings) {
  const allowed = teacherEmail(settings);
  return Boolean(allowed && email?.trim().toLowerCase() === allowed);
}
export function googleProvider(settings: AuthSettings) {
  if (settings.FUNKWIZ_LOCAL_CLASSROOM === "true") return undefined;
  const clientId = settings.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = settings.GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret
    ? { clientId, clientSecret, prompt: "select_account" as const }
    : undefined;
}
/** GitHub is a public-signup provider; individual installs keep their own flows. */
export function githubProvider(settings: AuthSettings) {
  if (!hostedMode(settings)) return undefined;
  const clientId = settings.GITHUB_CLIENT_ID?.trim();
  const clientSecret = settings.GITHUB_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
}
/** Bot protection for the public forms that create accounts or send email. */
export function turnstileKeys(settings: AuthSettings) {
  if (!hostedMode(settings)) return undefined;
  const siteKey = settings.TURNSTILE_SITE_KEY?.trim();
  const secretKey = settings.TURNSTILE_SECRET_KEY?.trim();
  return siteKey && secretKey ? { siteKey, secretKey } : undefined;
}
/** Setting both values is how the operator adopts the privacy and terms pages. */
export function legalOperator(settings: AuthSettings) {
  if (!hostedMode(settings)) return undefined;
  const name = settings.LEGAL_OPERATOR_NAME?.trim();
  const email = settings.LEGAL_CONTACT_EMAIL?.trim();
  return name && email ? { name, email } : undefined;
}
/** Hosted passwords need working email, because every address must be confirmed. */
export function passwordAuthEnabled(settings: AuthSettings) {
  return !hostedMode(settings) || emailConfigured(settings);
}
export function authConfigured(settings: AuthSettings) {
  const hosted = hostedMode(settings);
  if (
    (!hosted && !teacherEmail(settings)) ||
    (!hosted && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(teacherEmail(settings)))
  )
    return false;
  if ((settings.BETTER_AUTH_SECRET?.trim().length ?? 0) < 32) return false;
  if (
    hosted &&
    !googleProvider(settings) &&
    !githubProvider(settings) &&
    !passwordAuthEnabled(settings)
  )
    return false;
  if (settings.FUNKWIZ_LOCAL_CLASSROOM === "true")
    return Boolean(classroomOrigin(settings));
  try {
    const url = new URL(settings.BETTER_AUTH_URL ?? "");
    return (
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname))
    );
  } catch {
    return false;
  }
}
export function trustedOrigins(settings: AuthSettings) {
  const url = new URL(settings.BETTER_AUTH_URL!);
  const origins = [url.origin];
  if (["localhost", "127.0.0.1"].includes(url.hostname)) {
    url.hostname = url.hostname === "localhost" ? "127.0.0.1" : "localhost";
    origins.push(url.origin);
  }
  return origins;
}

export const resetEmailConfigured = emailConfigured;
