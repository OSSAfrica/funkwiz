/**
 * Who can ask to be let in (docs/AI_APPS.md). Free of server imports: the Allow
 * page uses it too.
 */
export type App = {
  /** Fits after "Let". */
  name: string;
  /** Where the answer goes, for people to check. */
  sendsTo: string;
  /** Who gets what it reads. Unknown for a program on someone's computer. */
  company?: string;
};

/**
 * Apps known by a page on their maker's own site, which also says where answers may
 * be sent, so nobody else can pass for them.
 */
export const APPS: Record<string, App> = {
  "https://claude.ai/oauth/mcp-oauth-client-metadata": {
    name: "Claude",
    sendsTo: "claude.ai",
    company: "Anthropic, the company behind Claude",
  },
  "https://claude.ai/oauth/claude-code-client-metadata": {
    name: "Claude Code",
    sendsTo: "a program on this computer",
    company: "Anthropic, the company behind Claude",
  },
  "https://chatgpt.com/oauth/client.json": {
    name: "ChatGPT",
    sendsTo: "chatgpt.com",
    company: "OpenAI, the company behind ChatGPT",
  },
  "https://chatgpt.com/oauth/codex/client.json": {
    name: "Codex",
    sendsTo: "a program on this computer",
    company: "OpenAI, the company behind Codex",
  },
  "https://vscode.dev/oauth/client-metadata.json": {
    name: "Visual Studio Code",
    sendsTo: "Visual Studio Code on this computer",
  },
};

/**
 * The others sign themselves up, and can call themselves anything. So what counts is
 * where the answer goes. Exact places only: a page elsewhere on the same site might
 * pass the answer on.
 */
const PLACES: { at: RegExp; app: App }[] = [
  {
    at: /^https:\/\/(?:www\.)?grok\.com\/connectors(?:\/oauth\/callback|-oauth-exchange-code)\/?$/,
    app: {
      name: "Grok",
      sendsTo: "grok.com",
      company: "xAI, the company behind Grok",
    },
  },
  {
    at: /^https:\/\/chatgpt\.com\/(?:connector\/oauth\/[\w-]+|connector_platform_oauth_redirect)$/,
    app: APPS["https://chatgpt.com/oauth/client.json"]!,
  },
  {
    at: /^https:\/\/www\.cursor\.com\/agents\/mcp\/oauth\/callback$/,
    app: { name: "Cursor", sendsTo: "cursor.com" },
  },
  {
    at: /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?(?:\/[\w\-./]*)?$/,
    app: {
      name: "an app on your computer",
      sendsTo: "a program on this computer",
    },
  },
];

/** The app that gets answers at this address. */
export const appAt = (address: unknown): App | undefined =>
  typeof address === "string"
    ? PLACES.find(({ at }) => at.test(address))?.app
    : undefined;

export const publishedApp = (clientId: unknown): App | undefined =>
  typeof clientId === "string" && Object.hasOwn(APPS, clientId)
    ? APPS[clientId]
    : undefined;

/** Funkwiz gives those that sign themselves up an id, which is never an address. */
export const mayBeApp = (clientId: unknown): clientId is string =>
  typeof clientId === "string" &&
  (/^[\w-]{16,128}$/.test(clientId) || Boolean(publishedApp(clientId)));

/** Who is asking, by what they are known by and where the answer goes. */
export const appOf = (clientId: unknown, address: unknown): App | undefined =>
  publishedApp(clientId) ?? (mayBeApp(clientId) ? appAt(address) : undefined);

export const READ = "quizzes:read";
export const CHANGE = "quizzes:change";
/** Lets an app stay connected, so teachers don't sign in again every hour. */
export const STAY = "offline_access";

export type Access = "read" | "change";
export const scopesFor = (access: Access) =>
  access === "change" ? [READ, CHANGE] : [READ];
export const accessOf = (scopes: readonly string[]): Access | undefined =>
  scopes.includes(READ)
    ? scopes.includes(CHANGE)
      ? "change"
      : "read"
    : undefined;

export const CONNECTOR_PATH = "/mcp";
