export const organizationKinds = ["school", "organization"] as const;
export type OrganizationKind = (typeof organizationKinds)[number];

/** Each free organization shares in paid resources, so one person gets a few. */
export const ORGANIZATIONS_PER_PERSON = 2;
export const MEMBERS_PER_ORGANIZATION = 100;
/** Anyone can sign up, so invitations must not become a way to send spam. */
export const INVITATIONS_PER_DAY = 50;
export const JOIN_LINK_DAYS = 30;
/** Time to change your mind, and for everyone to save what they need. */
export const CLOSING_DAYS = 14;

/** Names appear in invitation emails, where a web address would become a link. */
export function organizationNameProblem(name: string) {
  const text = name.trim();
  if (!text || text.length > 100)
    return "Enter a name of up to 100 characters.";
  if (
    /[\p{Cc}\u202a-\u202e\u2066-\u2069<>]/u.test(text) ||
    !/[\p{L}\p{N}]/u.test(text)
  )
    return "Use letters and numbers in the name.";
  if (/:\/\/|\bwww\.|@|\/|[\p{L}\p{N}-]\.\p{L}{2,}/iu.test(text))
    return "Use the name only, without a web or email address.";
  return null;
}

// Anyone can have an address at these, so they never identify a school.
const sharedDomains = new Set([
  "aol.com",
  "gmail.com",
  "gmx.com",
  "googlemail.com",
  "hotmail.com",
  "icloud.com",
  "live.com",
  "mail.com",
  "msn.com",
  "outlook.com",
  "proton.me",
  "protonmail.com",
  "yahoo.com",
  "yandex.com",
  "zoho.com",
]);
/** Returns a clean domain, or null when it cannot belong to one school. */
export function schoolDomain(value: string) {
  const domain = value.trim().toLowerCase().replace(/^@/, "");
  return domain.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(
      domain,
    ) &&
    !sharedDomains.has(domain)
    ? domain
    : null;
}
export const emailDomain = (email: string) =>
  email.slice(email.lastIndexOf("@") + 1).toLowerCase();

/** Splits pasted addresses on spaces, commas, semicolons or new lines. */
export function invitedEmails(text: string) {
  const all = text
    .split(/[\s,;]+/)
    .map((email) => email.replace(/^<|>$/g, "").toLowerCase())
    .filter(Boolean);
  const emails = [...new Set(all)];
  return {
    emails,
    invalid: emails.filter(
      (email) =>
        email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email),
    ),
  };
}
