/**
 * Where signing in may lead besides the library. Only these two pages, so a link
 * to the sign-in page can never send anyone to another site.
 */
export function returnTo(value: unknown): string | undefined {
  return typeof value === "string" &&
    value.length <= 8000 &&
    (/^\/connect\?request=[\w%.~*+-]+$/.test(value) ||
      /^\/\?quiz=[0-9a-f-]{36}$/.test(value))
    ? value
    : undefined;
}
