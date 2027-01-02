/// <reference types="@cloudflare/vitest-plugin/types" />
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { createAuth, getTeacherSession } from "../src/lib/auth.server";
import { requireWorkspace } from "../src/lib/workspace.server";

const origin = "https://quiz.example.test";
const clientId = "hosted-test-client-id";
const signing = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
let keys: CryptoKeyPair;
let jwk: JsonWebKey;
let emails: { to: string[]; subject: string; text: string }[] = [];
let mailStatus = 200;
let github = { email: "", verified: true };
const password = "Hosted-test-password-42!";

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
function post(path: string, body: unknown, cookie = "", captcha = "") {
  return createAuth(false).handler(
    new Request(`${origin}/api/auth${path}`, {
      method: "POST",
      headers: {
        origin,
        cookie,
        ...(captcha ? { "x-captcha-response": captcha } : {}),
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
    GITHUB_CLIENT_ID: "hosted-test-github-id",
    GITHUB_CLIENT_SECRET: "hosted-test-github-secret",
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
  emails = [];
  mailStatus = 200;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === "https://www.googleapis.com/oauth2/v3/certs")
      return Response.json({
        keys: [{ ...jwk, kid: "test-key", alg: "RS256", use: "sig" }],
      });
    if (url === "https://api.resend.com/emails") {
      if (mailStatus === 200) emails.push(JSON.parse(String(init?.body)));
      return Response.json({ id: "fake-mail-id" }, { status: mailStatus });
    }
    if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify")
      return Response.json({
        success: JSON.parse(String(init?.body)).response === "good-token",
      });
    if (url === "https://github.com/login/oauth/access_token")
      return Response.json({
        access_token: "fake-github-token",
        token_type: "bearer",
        scope: "read:user,user:email",
      });
    if (url === "https://api.github.com/user")
      return Response.json({
        id: `github-${github.email}`,
        login: "octo",
        name: "Octo",
        email: null,
      });
    if (url === "https://api.github.com/user/emails")
      return Response.json([
        { email: github.email, primary: true, verified: github.verified },
      ]);
    throw new Error(`Unexpected outbound request: ${url}`);
  });
  await env.DB.batch(
    [
      "quiz",
      "live_session",
      "user",
      "organization",
      "verification",
      "rate_limit",
    ].map((table) => env.DB.prepare(`DELETE FROM ${table}`)),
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
  // Even a session pointing at another tenant only opens the teacher's own.
  await env.DB.prepare(
    "UPDATE session SET active_organization_id = ? WHERE user_id = ?",
  )
    .bind(adaScope.workspaceId, benScope.user.id)
    .run();
  expect(await requireWorkspace(benHeaders)).toMatchObject({
    workspaceId: benScope.workspaceId,
    role: "owner",
  });
  // The same goes for a school that paused them.
  await env.DB.prepare(
    "INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ('paused', ?, ?, 'paused', 0)",
  )
    .bind(adaScope.workspaceId, benScope.user.id)
    .run();
  expect((await requireWorkspace(benHeaders)).workspaceId).toBe(
    benScope.workspaceId,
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

/** Completes the real redirect flow with GitHub's endpoints replaced. */
async function signInGitHub(email: string, verified = true) {
  github = { email, verified };
  const start = await post("/sign-in/social", {
    provider: "github",
    callbackURL: `${origin}/`,
    errorCallbackURL: `${origin}/login`,
  });
  const { url } = await start.json<{ url: string }>();
  expect(new URL(url).searchParams.get("redirect_uri")).toBe(
    `${origin}/api/auth/callback/github`,
  );
  const response = await createAuth(false).handler(
    new Request(
      `${origin}/api/auth/callback/github?code=fake&state=${new URL(url).searchParams.get("state")}`,
      { headers: { cookie: cookies(start), "cf-connecting-ip": "192.0.2.30" } },
    ),
  );
  return {
    location: new URL(response.headers.get("location")!),
    cookie: cookies(response),
  };
}
const cookies = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
const signUp = (email: string, extra = {}) =>
  post("/sign-up/email", { name: "Ada", email, password, ...extra });
const signInPassword = (email: string, value = password) =>
  post("/sign-in/email", { email, password: value });
const mailLink = (index = emails.length - 1) =>
  new URL(emails[index].text.match(/https:\/\/[^\s]+/)![0]);
const verify = (link: URL) =>
  createAuth(false).handler(
    new Request(
      `${origin}/api/auth/verify-email?token=${link.searchParams.get("token")}`,
      { headers: { "cf-connecting-ip": "192.0.2.30" } },
    ),
  );
const resetPassword = (link: URL, newPassword: string) =>
  post("/reset-password", {
    token: link.searchParams.get("token"),
    newPassword,
  });

test("a verified GitHub email creates a workspace and an unverified one does not", async () => {
  const ok = await signInGitHub("octo@example.test");
  expect(ok.location.pathname).toBe("/");
  expect(
    await requireWorkspace(new Headers({ cookie: ok.cookie })),
  ).toMatchObject({ role: "owner", school: true });

  const refused = await signInGitHub("unverified@example.test", false);
  expect(refused.location.pathname).toBe("/login");
  expect(refused.location.searchParams.get("error")).toBe("email_not_verified");
  expect(await count("user")).toBe(1);
  expect(await count("organization")).toBe(1);
});

test("Google and GitHub with the same verified email share one account", async () => {
  await signIn("ada@example.test");
  expect((await signInGitHub("ada@example.test")).location.pathname).toBe("/");
  expect(await count("user")).toBe(1);
  expect(await count("organization")).toBe(1);
});

test("a password account gets nothing until its email is confirmed", async () => {
  expect((await signUp("Ada@Example.test")).status).toBe(200);
  expect(emails.map((mail) => mail.subject)).toEqual([
    "Confirm your email for Funkwiz",
  ]);
  const link = mailLink();
  expect(link.origin + link.pathname).toBe(`${origin}/verify-email`);
  expect(await count("organization")).toBe(0);
  expect((await signInPassword("ada@example.test")).status).toBe(403);
  expect(await count("session")).toBe(0);

  const confirmed = await verify(link);
  expect(confirmed.status).toBe(200);
  expect(await count("session")).toBe(0);
  expect(emails.at(-1)!.subject).toBe("Welcome to your Funkwiz classroom");
  expect(emails.at(-1)!.text).not.toContain("setup code");

  const response = await signInPassword("ada@example.test");
  expect(response.status).toBe(200);
  expect(
    await requireWorkspace(new Headers({ cookie: cookies(response) })),
  ).toMatchObject({ role: "owner" });
});

test("the configured operator email gets no special signup treatment", async () => {
  expect((await signUp(env.TEACHER_EMAIL)).status).toBe(200);
  expect((await signInPassword(env.TEACHER_EMAIL)).status).toBe(403);
});

test("signing up again reveals nothing and lets only the inbox owner recover", async () => {
  await signIn("ada@example.test");
  emails = [];
  const fresh = await (await signUp("new@example.test")).json<object>();
  const taken = await (await signUp("ada@example.test")).json<object>();
  expect(Object.keys(taken).sort()).toEqual(Object.keys(fresh).sort());
  expect(emails.at(-1)).toMatchObject({
    to: ["ada@example.test"],
    subject: "You already have a Funkwiz account",
  });
  expect((await signInPassword("ada@example.test")).status).toBe(401);
});

test("someone else's unconfirmed signup cannot take over an email's real owner", async () => {
  const stranger = "Stranger-chosen-password-1!";
  await post("/sign-up/email", {
    name: "Stranger",
    email: "ada@example.test",
    password: stranger,
  });
  // Google does not silently join an account whose password someone else knows.
  const google = await signIn("ada@example.test");
  expect(google.response.ok).toBe(false);
  expect(await count("session")).toBe(0);

  await signUp("ada@example.test");
  expect((await resetPassword(mailLink(), password)).status).toBe(200);
  expect((await signInPassword("ada@example.test", stranger)).status).toBe(401);
  expect((await signInPassword("ada@example.test")).status).toBe(200);
  expect((await signIn("ada@example.test")).response.status).toBe(200);
  expect(await count("user")).toBe(1);
});

test("an unverified Google email cannot join an existing password account", async () => {
  await signUp("ada@example.test");
  await verify(mailLink());
  const { response } = await signIn("ada@example.test", false);
  expect(response.ok).toBe(false);
  expect(await count("session")).toBe(0);
});

test("password recovery answers the same for unknown emails and failed delivery", async () => {
  await signUp("ada@example.test");
  await verify(mailLink());
  const request = (email: string) =>
    post("/request-teacher-password-reset", { email });
  const known = await request("ada@example.test");
  const unknown = await request("nobody@example.test");
  expect([known.status, unknown.status]).toEqual([200, 200]);
  expect(await known.text()).toBe(await unknown.text());
  await vi.waitFor(() =>
    expect(emails.at(-1)!.subject).toBe("Reset your Funkwiz password"),
  );
  const link = mailLink();
  mailStatus = 503;
  expect((await request("ada@example.test")).status).toBe(200);
  mailStatus = 200;
  expect((await resetPassword(link, "Another-password-2027!")).status).toBe(
    200,
  );
  expect(emails.at(-1)).toMatchObject({
    to: ["ada@example.test"],
    subject: "Your Funkwiz password was updated",
  });
});

test("repeated requests cannot flood one inbox", async () => {
  await signUp("ada@example.test");
  for (let index = 0; index < 8; index++) {
    await env.DB.prepare(
      "DELETE FROM rate_limit WHERE key NOT LIKE 'mail:%'",
    ).run();
    await signInPassword("ada@example.test");
  }
  expect(emails).toHaveLength(5);
  await env.DB.prepare(
    "UPDATE rate_limit SET last_request = last_request - 3600001",
  ).run();
  await signInPassword("ada@example.test");
  expect(emails).toHaveLength(6);
});

test("an invitation survives the confirmation step", async () => {
  const token = "a".repeat(43);
  await signUp("ada@example.test", {
    callbackURL: `${origin}/accept-invite?token=${token}`,
  });
  expect(mailLink().searchParams.get("invite")).toBe(token);
  await signUp("ben@example.test", {
    callbackURL: `${origin}/?token=${token}`,
  });
  expect(mailLink().searchParams.has("invite")).toBe(false);
});

test("passwords are unavailable without email, and setup codes always are", async () => {
  const key = (env as { RESEND_API_KEY?: string }).RESEND_API_KEY;
  Object.assign(env, { RESEND_API_KEY: "" });
  try {
    expect((await signUp("ada@example.test")).ok).toBe(false);
    expect((await signInPassword("ada@example.test")).ok).toBe(false);
  } finally {
    Object.assign(env, { RESEND_API_KEY: key });
  }
  const reset = await post("/reset-with-setup-code", {
    email: env.TEACHER_EMAIL,
    setupCode: env.TEACHER_SETUP_TOKEN,
    newPassword: password,
  });
  expect(reset.status).toBe(403);
  expect(await count("user")).toBe(0);
});

test("the security check guards signup and recovery but not sign-in", async () => {
  const keys = { TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret" };
  Object.assign(env, keys);
  try {
    const signUp = (captcha?: string) =>
      post(
        "/sign-up/email",
        { name: "Ada", email: "bot@example.test", password },
        "",
        captcha,
      );
    expect((await signUp()).status).toBe(400);
    expect((await signUp("bad-token")).status).toBe(403);
    const reset = { email: "bot@example.test" };
    expect((await post("/request-teacher-password-reset", reset)).status).toBe(
      400,
    );
    expect(await count("user")).toBe(0);
    expect(emails).toEqual([]);

    expect((await signUp("good-token")).status).toBe(200);
    expect(await count("user")).toBe(1);
    expect((await signIn("google-user@example.test")).response.status).toBe(
      200,
    );
  } finally {
    for (const key of Object.keys(keys))
      delete (env as unknown as Record<string, unknown>)[key];
  }
});

/** Leaves the data a Personal installation has before it becomes Hosted. */
async function personalInstallation(verified: boolean) {
  Object.assign(env, { FUNKWIZ_MODE: "personal" });
  try {
    const response = await createAuth(false).handler(
      new Request(`${origin}/api/auth/sign-up/email`, {
        method: "POST",
        headers: {
          origin,
          "Content-Type": "application/json",
          "cf-connecting-ip": "192.0.2.30",
          "x-teacher-setup-code": env.TEACHER_SETUP_TOKEN,
        },
        body: JSON.stringify({
          name: "Owner",
          email: env.TEACHER_EMAIL,
          password,
        }),
      }),
    );
    expect(response.status).toBe(200);
    const { id } = (await env.DB.prepare("SELECT id FROM user").first<{
      id: string;
    }>())!;
    const game = (gameId: string, status: string, expires: number) =>
      env.DB.prepare(
        "INSERT INTO live_session(id,owner_id,code,title,status,created_at,expires_at) VALUES(?,?,'123456','Game',?,0,?)",
      ).bind(gameId, id, status, expires);
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO quiz(id,owner_id,title,description,cover,questions,created_at,updated_at) VALUES('old-quiz',?,'Old','','space','[]',0,0)",
      ).bind(id),
      game("old-report", "finished", 1),
      game("abandoned", "lobby", 1),
      game("playing", "active", Date.now() + 60_000),
      env.DB.prepare("UPDATE user SET email_verified = ?").bind(
        verified ? 1 : 0,
      ),
    ]);
    emails = [];
    return cookies(response);
  } finally {
    Object.assign(env, { FUNKWIZ_MODE: "hosted" });
  }
}
const placed = async () =>
  (
    await env.DB.prepare(
      "SELECT id, workspace_id FROM quiz UNION ALL SELECT id, workspace_id FROM live_session ORDER BY id",
    ).all<{ id: string; workspace_id: string | null }>()
  ).results;

test("a Personal owner signs in again after the switch and keeps their library", async () => {
  const old = await personalInstallation(true);
  // That session belongs to no workspace, so it must not strand them in one.
  expect(
    await getTeacherSession(new Headers({ cookie: old }), false),
  ).toBeNull();

  const scope = await requireWorkspace(
    new Headers({ cookie: (await signIn(env.TEACHER_EMAIL)).cookie }),
  );
  const workspace_id = scope.workspaceId;
  expect(await placed()).toEqual([
    { id: "abandoned", workspace_id },
    { id: "old-quiz", workspace_id },
    { id: "old-report", workspace_id },
    { id: "playing", workspace_id: null },
  ]);
  expect(
    await env.DB.prepare(
      "SELECT visibility FROM quiz WHERE id = 'old-quiz'",
    ).first(),
  ).toEqual({ visibility: "private" });

  const migrated = async () =>
    (
      await env.DB.prepare(
        "SELECT id FROM workspace_audit WHERE action = 'library.migrated'",
      ).all()
    ).results.length;
  await signIn(env.TEACHER_EMAIL);
  expect(await migrated()).toBe(1);

  // A game in progress keeps running and follows once it is over.
  await env.DB.prepare(
    "UPDATE live_session SET status = 'finished' WHERE id = 'playing'",
  ).run();
  await signIn(env.TEACHER_EMAIL);
  expect(
    (await placed()).every((row) => row.workspace_id === workspace_id),
  ).toBe(true);
  expect(await count("user")).toBe(1);
});

test("a Personal owner with an unconfirmed password account confirms it once", async () => {
  await personalInstallation(false);
  expect((await signInPassword(env.TEACHER_EMAIL)).status).toBe(403);
  expect((await verify(mailLink())).status).toBe(200);
  const response = await signInPassword(env.TEACHER_EMAIL);
  expect(response.status).toBe(200);
  const scope = await requireWorkspace(
    new Headers({ cookie: cookies(response) }),
  );
  expect(await placed()).toContainEqual({
    id: "old-quiz",
    workspace_id: scope.workspaceId,
  });
});

test("signing in moves nobody else's unplaced work", async () => {
  await personalInstallation(true);
  await signIn("ada@example.test");
  expect((await placed()).every((row) => row.workspace_id === null)).toBe(true);
});
