import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { env, waitUntil } from "cloudflare:workers";
import { createAuth, database } from "../auth.server";
import { aiAppsEnabled, authConfigured } from "../auth-policy";
import { reserveDailyGeneration } from "../quiz-ai-usage.server";
import { accessOf, CHANGE, CONNECTOR_PATH, READ } from "./apps";
import { allowedNow, forgetUnused } from "./connections.server";
import { teacherNow } from "./quizzes.server";
import { aiAppServer } from "./tools.server";

/**
 * Requests each teacher's apps can make in a day, all together. A long chat needs
 * a few dozen; this only stops one that has run away.
 */
export const AI_APP_REQUESTS_A_DAY = 2000;
/** Twice what the largest quiz needs. */
const MOST_BYTES = 1024 * 1024;

const failure = (status: number, message: string, headers?: HeadersInit) =>
  Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message }, id: null },
    { status, headers },
  );
const notFound = () => new Response("Not found", { status: 404 });
const isOn = () => authConfigured(env) && aiAppsEnabled(env);
const siteOrigin = () => new URL(env.BETTER_AUTH_URL).origin;

type Pass = { sub?: unknown; azp?: unknown; scope?: unknown };

/** One request from an app whose pass was checked already. */
async function answerApp(request: Request, pass: Pass) {
  const { sub: userId, azp: clientId, scope } = pass;
  if (typeof userId !== "string" || typeof clientId !== "string")
    return failure(403, "This pass isn’t for a teacher.");
  const db = database();
  const origin = siteOrigin();
  const [allowed, teacher] = await Promise.all([
    allowedNow(db, userId, clientId),
    teacherNow(db, env, userId, clientId),
  ]);
  const granted = String(scope ?? "").split(" ");
  const access = accessOf(allowed.filter((name) => granted.includes(name)));
  // A 401, so that the app asks to be let in again instead of giving up.
  if (!access || !teacher)
    return failure(401, "Funkwiz was disconnected. Connect it again.", {
      "WWW-Authenticate": `Bearer error="invalid_token", resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
    });
  if (
    !(await reserveDailyGeneration(
      env.DB,
      { type: "ai-app", id: userId },
      AI_APP_REQUESTS_A_DAY,
    ))
  )
    return failure(
      429,
      "That’s all Funkwiz can do for you today. Try again after midnight UTC.",
      { "Retry-After": "3600" },
    );
  return createMcpHandler(() => aiAppServer({ db, teacher, origin, access }), {
    maxRequestBodySize: MOST_BYTES,
    onerror: () => {},
  }).fetch(request);
}

/** `/mcp`, where Claude, ChatGPT and other apps ask for things. */
export async function aiAppResponse(request: Request): Promise<Response> {
  if (!isOn()) return notFound();
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  return requireMcpAuth(createAuth(false), answerApp, {
    resource: new URL(CONNECTOR_PATH, siteOrigin()).href,
    requiredScopes: [READ],
    challengeScopes: [READ, CHANGE],
  })(request);
}

/** Hands what an app asked, exactly as it came because it is signed, to /connect. */
export function askResponse(request: Request): Response {
  if (!isOn()) return notFound();
  waitUntil(
    forgetUnused(database()).catch(() =>
      console.error("Old AI app sign-ups could not be removed."),
    ),
  );
  const { search } = new URL(request.url);
  return new Response(null, {
    status: 302,
    headers: {
      Location: `/connect?${new URLSearchParams({ request: search.slice(1) })}`,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

/** Where apps look up how to sign people in. Better Auth answers, at the root. */
export function aiAppDiscovery(request: Request) {
  const { pathname } = new URL(request.url);
  return /^\/\.well-known\/(?:oauth-|openid-configuration)/.test(pathname) &&
    isOn()
    ? createAuth(false).handler(request)
    : undefined;
}
