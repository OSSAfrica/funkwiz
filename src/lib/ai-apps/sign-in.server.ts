import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { jwt } from "better-auth/plugins";
import {
  appAt,
  publishedApp,
  CHANGE,
  CONNECTOR_PATH,
  READ,
  STAY,
} from "./apps";

/** Where apps send people: it hands over to the Allow page. */
export const ASK_PATH = "/api/ai-apps/ask";

/**
 * What OpenAI's apps say about themselves, as read on 1 January 2027 and described in
 * its documentation. Its site turns away some servers, those on Cloudflare among
 * them, and then this is used.
 */
const COPIES: Record<string, object> = {
  "https://chatgpt.com/oauth/client.json": {
    client_name: "ChatGPT",
    client_uri: "https://chatgpt.com/",
    redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
  },
  "https://chatgpt.com/oauth/codex/client.json": {
    client_name: "Codex",
    client_uri: "https://chatgpt.com/codex",
    application_type: "native",
    redirect_uris: ["http://127.0.0.1/callback", "http://localhost/callback"],
  },
};
const turnedAway = (status: number) =>
  status === 403 || status === 429 || status >= 500;

/**
 * Reads what an app says about itself. Only the addresses in `APPS`, so nobody can
 * make the server fetch anything else, and never where a redirect points.
 */
export async function fetchAppDetails(
  input: RequestInfo | URL,
  init?: RequestInit,
) {
  const url = input instanceof Request ? input.url : String(input);
  if (!publishedApp(url)) throw new Error("Not an app Funkwiz knows");
  const response = await fetch(url, { ...init, redirect: "manual" });
  if (response.status >= 300 && response.status < 400) throw new Error("Moved");
  if (turnedAway(response.status) && Object.hasOwn(COPIES, url)) {
    await response.body?.cancel();
    return Response.json(
      {
        client_id: url,
        ...COPIES[url],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      },
      { headers: { "Cache-Control": "max-age=300" } },
    );
  }
  if (!response.ok) return response;
  const details = (await response.json()) as Record<string, unknown>;
  const ways = details.token_endpoint_auth_methods_supported;
  // ChatGPT can do without a signature of its own, as it must here, but names the
  // one with as its favourite. Better Auth reads only the favourite.
  if (Array.isArray(ways) && ways.includes("none"))
    details.token_endpoint_auth_method = "none";
  return Response.json(details, {
    headers: {
      "Cache-Control": response.headers.get("cache-control") ?? "no-store",
    },
  });
}

/** Control and direction characters could make a name read as something else. */
const plainName = (name: unknown) =>
  typeof name === "string"
    ? name
        .replace(/[\p{C}\p{Z}]+/gu, " ")
        .trim()
        .slice(0, 60)
    : undefined;

/**
 * For apps that sign themselves up, such as Grok and Codex. Only those whose answers
 * go to a place Funkwiz knows, and nothing else they say about themselves is kept but a
 * name.
 */
const signUps = {
  id: "funkwiz-app-sign-ups",
  hooks: {
    before: [
      {
        matcher: ({ path }) => path === "/oauth2/register",
        handler: createAuthMiddleware(async ({ body }) => {
          const addresses: unknown = body?.redirect_uris;
          if (
            !Array.isArray(addresses) ||
            addresses.length === 0 ||
            addresses.length > 5 ||
            !addresses.every(
              (address) => appAt(address) && address.length <= 300,
            )
          )
            throw new APIError("BAD_REQUEST", {
              error: "invalid_redirect_uri",
              error_description:
                "Funkwiz doesn’t send answers to that address.",
            });
          const clean = {
            redirect_uris: addresses,
            client_name: plainName(body.client_name) || undefined,
            application_type: addresses.some((at) => at.startsWith("http:"))
              ? "native"
              : "web",
            token_endpoint_auth_method: "none",
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
          };
          // In place: what a hook returns is added to what was sent, not put instead.
          for (const key of Object.keys(body)) delete body[key];
          Object.assign(body, clean);
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;

/** Better Auth's parts for letting apps in. */
export const aiAppPlugins = (site: string) => [
  signUps,
  jwt({ disableSettingJwtHeader: true }),
  mcp({
    loginPage: ASK_PATH,
    consentPage: ASK_PATH,
    resource: new URL(CONNECTOR_PATH, site).href,
    scopes: [STAY, READ, CHANGE],
    grantTypes: ["authorization_code", "refresh_token"],
    // Apps may sign themselves up, within `signUps`. People can't do it for them.
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    clientPrivileges: () => false,
    // Time to sign in, or to make an account, before allowing.
    signedQueryExpiresIn: 30 * 60,
    advertisedMetadata: { token_endpoint_auth_methods_supported: ["none"] },
    // Everyone who uses Claude, or Grok, comes from the same few addresses.
    rateLimit: {
      token: { window: 60, max: 600 },
      register: { window: 60, max: 30 },
    },
  }),
  cimd({
    fetchClientMetadataResource: fetchAppDetails,
    metadataProfile: "mcp-2026-07-28",
    isMetadataDocumentUrlAllowed: (url) => Boolean(publishedApp(url)),
  }),
];

/** Better Auth addresses that must not answer: a signed-in page's own pass. */
export const AI_APP_DISABLED_PATHS = ["/token"];
