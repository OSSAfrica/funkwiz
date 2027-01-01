/// <reference types="@cloudflare/vitest-plugin/types" />
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { createAuth } from "../src/lib/auth.server";
import { requireWorkspace } from "../src/lib/workspace.server";

const origin = "https://quiz.example.test";
const clientId = "hosted-test-client-id";
const signing = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
let keys: CryptoKeyPair;
let jwk: JsonWebKey;

const base64url = (value: string | ArrayBuffer) =>
  btoa(
    typeof value === "string"
      ? value
      : String.fromCharCode(...new Uint8Array(value)),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/** Signs a token the way Google would, using a key only this test knows. */
async function googleToken(email: string, verified = true) {
  const now = Math.floor(Date.now() / 1000);
  const body = [
    { alg: "RS256", kid: "test-key", typ: "JWT" },
    {
      iss: "https://accounts.google.com",
      aud: clientId,
      sub: `google-${email}`,
      email,
      email_verified: verified,
      name: email.split("@")[0],
      iat: now,
      exp: now + 600,
    },
  ]
    .map((part) => base64url(JSON.stringify(part)))
    .join(".");
  const signature = await crypto.subtle.sign(
    signing,
    keys.privateKey,
    new TextEncoder().encode(body),
  );
  return `${body}.${base64url(signature)}`;
}
function post(path: string, body: unknown, cookie = "") {
  return createAuth(false).handler(
    new Request(`${origin}/api/auth${path}`, {
      method: "POST",
      headers: {
        origin,
        cookie,
        "Content-Type": "application/json",
        "cf-connecting-ip": "192.0.2.30",
      },
      body: JSON.stringify(body),
    }),
  );
}
async function signIn(email: string, verified = true) {
  const response = await post("/sign-in/social", {
    provider: "google",
    idToken: { token: await googleToken(email, verified) },
  });
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  return { response, cookie };
}
const count = async (table: "user" | "organization" | "member" | "session") =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{
    n: number;
  }>())!.n;

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  Object.assign(env, {
    FUNKWIZ_MODE: "hosted",
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: "hosted-test-client-secret",
  });
  keys = (await crypto.subtle.generateKey(
    {
      ...signing,
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
    },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  jwk = (await crypto.subtle.exportKey("jwk", keys.publicKey)) as JsonWebKey;
});
beforeEach(async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === "https://www.googleapis.com/oauth2/v3/certs")
      return Response.json({
        keys: [{ ...jwk, kid: "test-key", alg: "RS256", use: "sig" }],
      });
    if (url === "https://api.resend.com/emails")
      return Response.json({ id: "fake-mail-id" });
    throw new Error(`Unexpected outbound request: ${url}`);
  });
  await env.DB.batch(
    ["user", "organization", "verification", "rate_limit"].map((table) =>
      env.DB.prepare(`DELETE FROM ${table}`),
    ),
  );
});
afterEach(() => vi.restoreAllMocks());

test("first Google sign-in creates one owned workspace that later sign-ins reuse", async () => {
  const first = await signIn("ada@example.test");
  expect(first.response.status).toBe(200);
  const scope = await requireWorkspace(new Headers({ cookie: first.cookie }));
  expect(scope).toMatchObject({ role: "owner", school: true });
  expect(
    await env.DB.prepare(
      "SELECT organization_id, plan FROM hosted_tenant WHERE user_id = ?",
    )
      .bind(scope.user.id)
      .first(),
  ).toEqual({ organization_id: scope.workspaceId, plan: "free" });

  const again = await signIn("ada@example.test");
  expect(again.response.status).toBe(200);
  expect(
    (await requireWorkspace(new Headers({ cookie: again.cookie }))).workspaceId,
  ).toBe(scope.workspaceId);
  expect(await count("organization")).toBe(1);
  expect(await count("member")).toBe(1);
});

test("an unverified Google email gets no account, workspace or session", async () => {
  const { response, cookie } = await signIn("unverified@example.test", false);
  expect(response.ok).toBe(false);
  await expect(requireWorkspace(new Headers({ cookie }))).rejects.toThrow(
    "Sign in to continue.",
  );
  expect(await count("user")).toBe(0);
  expect(await count("organization")).toBe(0);
  expect(await count("session")).toBe(0);
});

test("teachers get separate workspaces and cannot switch into another tenant", async () => {
  const ada = await signIn("ada@example.test");
  const ben = await signIn("ben@example.test");
  const adaScope = await requireWorkspace(new Headers({ cookie: ada.cookie }));
  const benHeaders = new Headers({ cookie: ben.cookie });
  const benScope = await requireWorkspace(benHeaders);
  expect(benScope.workspaceId).not.toBe(adaScope.workspaceId);

  await expect(
    createAuth(false).api.setActiveOrganization({
      headers: benHeaders,
      body: { organizationId: adaScope.workspaceId! },
    }),
  ).rejects.toThrow();
  // Even a session pointing at another tenant grants nothing without membership.
  await env.DB.prepare(
    "UPDATE session SET active_organization_id = ? WHERE user_id = ?",
  )
    .bind(adaScope.workspaceId, benScope.user.id)
    .run();
  await expect(requireWorkspace(benHeaders)).rejects.toThrow(
    "Choose a workspace you belong to",
  );
});

test("hosted owners cannot create extra workspaces to multiply their allowance", async () => {
  const { cookie } = await signIn("ada@example.test");
  await expect(
    createAuth(false).api.createOrganization({
      headers: new Headers({ cookie }),
      body: { name: "Second", slug: "second" },
    }),
  ).rejects.toThrow();
  expect(await count("organization")).toBe(1);
});

test("password sign-up, sign-in and recovery are unavailable", async () => {
  const email = "ada@example.test";
  const password = "Hosted-test-password-42!";
  for (const [path, body] of [
    ["/sign-up/email", { name: "Ada", email, password }],
    ["/sign-in/email", { email, password }],
    [
      "/reset-with-setup-code",
      {
        email: env.TEACHER_EMAIL,
        setupCode: env.TEACHER_SETUP_TOKEN,
        newPassword: password,
      },
    ],
  ] as const)
    expect((await post(path, body)).ok, path).toBe(false);
  expect(await count("user")).toBe(0);
});
