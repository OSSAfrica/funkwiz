/**
 * Where signing in may lead besides the library. Only these pages, so a link
 * to the sign-in page can never send anyone to another site.
 */
export function returnTo(value: unknown): string | undefined {
  return typeof value === "string" &&
    value.length <= 8000 &&
    (/^\/connect\?request=[\w%.~*+-]+$/.test(value) ||
      /^\/\?quiz=[0-9a-f-]{36}$/.test(value) ||
      organizationPage.test(value))
    ? value
    : undefined;
}
const organizationPage =
  /^(?:\/new-organization|\/join-team\?token=[A-Za-z0-9_-]{43})$/;
/** Kept in the confirmation email, so a new teacher still reaches their school. */
export function returnAfterSignUp(callbackURL: string | null, origin: string) {
  if (!callbackURL || !URL.canParse(callbackURL, origin)) return undefined;
  const url = new URL(callbackURL, origin);
  const path = url.pathname + url.search;
  return url.origin === origin && organizationPage.test(path)
    ? path
    : undefined;
}
