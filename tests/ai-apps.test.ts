/// <reference types="@cloudflare/vitest-plugin/types" />
import { createHash, randomBytes } from "node:crypto";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { getAuthTables } from "better-auth/db";
import { getTableColumns } from "drizzle-orm";
import * as schema from "../src/db/schema";
import {
  APPS,
  appAt,
  appOf,
  CHANGE,
  READ,
  STAY,
} from "../src/lib/ai-apps/apps";
import {
  connectionsOf,
  disconnect,
  forgetUnused,
} from "../src/lib/ai-apps/connections.server";
import { chooseSpace, MOST_QUIZZES } from "../src/lib/ai-apps/quizzes.server";
import {
  AI_APP_REQUESTS_A_DAY,
  aiAppDiscovery,
  aiAppResponse,
  askResponse,
} from "../src/lib/ai-apps/server";
import { fetchAppDetails } from "../src/lib/ai-apps/sign-in.server";
import { deleteTeacher } from "../src/lib/account-deletion.server";
import { createAuth, database } from "../src/lib/auth.server";

const origin = "https://quiz.example.test";
const mcp = `${origin}/mcp`;
const claude = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const chatgpt = "https://chatgpt.com/oauth/client.json";
const claudeCallback = "https://claude.ai/api/mcp/auth_callback";
const password = "Ai-apps-test-password-42!";
let asked: string[] = [];

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  Object.assign(env, { FUNKWIZ_MODE: "hosted" });
});
beforeEach(async () => {
  asked = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    asked.push(url);
    if (url === "https://api.resend.com/emails")
      return Response.json({ id: "fake-mail-id" });
    if (url === claude)
      return Response.json({
        client_id: claude,
        client_name: "Claude",
        client_uri: "https://claude.ai",
        redirect_uris: [claudeCallback],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      });
    // OpenAI's site turns Cloudflare's servers away.
    if (url === chatgpt) return new Response("No", { status: 403 });
    throw new Error(`Unexpected outbound request: ${url}`);
  });
  await env.DB.batch(
    [
      "quiz",
      "organization",
      "user",
      "oauth_client",
      "quiz_ai_usage",
      "rate_limit",
      "verification",
    ].map((table) => env.DB.prepare(`DELETE FROM ${table}`)),
  );
});
afterEach(() => vi.restoreAllMocks());

const auth = (path: string, init: RequestInit = {}) =>
  createAuth(false).handler(
    new Request(`${origin}/api/auth${path}`, {
      redirect: "manual",
      ...init,
      headers: {
        origin,
        "cf-connecting-ip": "192.0.2.44",
        "Content-Type": "application/json",
        ...init.headers,
      },
    }),
  );

async function teacher(name: string) {
  const email = `${name}@example.test`;
  const made = await auth("/sign-up/email", {
    method: "POST",
    body: JSON.stringify({ email, password, name }),
  });
  expect(made.status).toBe(200);
  await env.DB.prepare("UPDATE user SET email_verified = 1 WHERE email = ?")
    .bind(email)
    .run();
  const signedIn = await auth("/sign-in/email", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  expect(signedIn.status).toBe(200);
  const cookie = signedIn.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  const row = await env.DB.prepare(
    "SELECT user.id, organization_id AS home FROM user JOIN hosted_tenant ON user_id = user.id WHERE email = ?",
  )
    .bind(email)
    .first<{ id: string; home: string }>();
  return { ...row!, cookie };
}
type Person = Awaited<ReturnType<typeof teacher>>;

/** Asks to be let in, as an app does. */
async function ask(
  person: Person | null,
  { app = claude, to = claudeCallback } = {},
) {
  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({
    response_type: "code",
    client_id: app,
    redirect_uri: to,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: "st+a/te=1",
    scope: `${READ} ${CHANGE} ${STAY}`,
    resource: mcp,
  });
  const response = await auth(`/oauth2/authorize?${query}`, {
    headers: person ? { cookie: person.cookie } : {},
  });
  return { location: response.headers.get("location") ?? "", verifier };
}
/** What the Allow page is given, after the redirect that hands it over. */
function handedOver(location: string) {
  const response = askResponse(new Request(new URL(location, origin)));
  const page = new URL(response.headers.get("location")!, origin);
  expect(page.pathname).toBe("/connect");
  return page.searchParams.get("request")!;
}
const decide = (person: Person, query: string, body: object, from = origin) =>
  auth("/oauth2/consent", {
    method: "POST",
    headers: { cookie: person.cookie, origin: from },
    body: JSON.stringify({ ...body, oauth_query: query }),
  });
async function token(fields: Record<string, string>) {
  const response = await auth("/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ resource: mcp, ...fields }),
  });
  return { status: response.status, body: (await response.json()) as any };
}
async function connect(
  person: Person,
  scope: string,
  { app = claude, to = claudeCallback } = {},
) {
  const { location, verifier } = await ask(person, { app, to });
  const decided = await decide(person, handedOver(location), {
    accept: true,
    scope,
  });
  const back = new URL(((await decided.json()) as { url: string }).url);
  expect(back.origin + back.pathname).toBe(to);
  expect(back.searchParams.get("state")).toBe("st+a/te=1");
  const { status, body } = await token({
    grant_type: "authorization_code",
    client_id: app,
    code: back.searchParams.get("code")!,
    redirect_uri: to,
    code_verifier: verifier,
  });
  expect(status).toBe(200);
  return body as { access_token: string; refresh_token: string };
}
async function call(pass: string | null, method: string, params: object = {}) {
  const response = await aiAppResponse(
    new Request(mcp, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(pass ? { Authorization: `Bearer ${pass}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
  );
  const text = await response.text();
  const json = text.startsWith("{")
    ? text
    : (/^data: (\{.*)$/m.exec(text)?.[1] ?? "null");
  return { response, body: JSON.parse(json) };
}
async function use(pass: string, name: string, args: object = {}) {
  const { response, body } = await call(pass, "tools/call", {
    name,
    arguments: args,
  });
  expect(response.status).toBe(200);
  const text = body.result.content[0].text as string;
  return body.result.isError ? { problem: text } : JSON.parse(text);
}
const everything = `${READ} ${CHANGE} ${STAY}`;
const question = {
  prompt: "Which planet is known as the Red Planet?",
  correctAnswer: "Mars",
  wrongAnswers: ["Venus", "Jupiter", "Saturn"],
};

test("the tables have every field the sign-in for apps uses", () => {
  const tables = getAuthTables(createAuth(false).options);
  expect(tables.oauthConsent).toBeTruthy();
  for (const [name, table] of Object.entries(tables)) {
    const known = schema[name as keyof typeof schema];
    expect(known, name).toBeTruthy();
    const columns = getTableColumns(known as typeof schema.user);
    for (const field of Object.keys(table.fields))
      expect(Object.keys(columns), `${name}.${field}`).toContain(field);
  }
});

test("an app finds out how to sign teachers in", async () => {
  const { response } = await call(null, "tools/list");
  expect(response.status).toBe(401);
  const pointer = /resource_metadata="([^"]+)"/.exec(
    response.headers.get("www-authenticate") ?? "",
  )?.[1];
  const resource = (await (await aiAppDiscovery(
    new Request(pointer!),
  ))!.json()) as {
    resource: string;
    authorization_servers: string[];
  };
  expect(resource.resource).toBe(mcp);
  const issuer = new URL(resource.authorization_servers[0]!);
  const found = (await (await aiAppDiscovery(
    new Request(
      `${issuer.origin}/.well-known/oauth-authorization-server${issuer.pathname}`,
    ),
  ))!.json()) as Record<string, unknown>;
  expect(found.client_id_metadata_document_supported).toBe(true);
  expect(found.code_challenge_methods_supported).toEqual(["S256"]);
  expect(aiAppDiscovery(new Request(`${origin}/reports`))).toBeUndefined();
});

test("a teacher lets Claude in, and it makes and changes a quiz", async () => {
  const ada = await teacher("ada");
  const { access_token: pass } = await connect(ada, everything);
  const tools = (await call(pass, "tools/list")).body.result.tools;
  expect(tools.map(({ name }: { name: string }) => name)).toEqual([
    "list_quizzes",
    "read_quiz",
    "create_quiz",
    "add_questions",
    "change_quiz",
  ]);

  const made = await use(pass, "create_quiz", {
    title: "Our solar system",
    questions: [
      question,
      { ...question, prompt: "Which is red?", seconds: 45 },
    ],
  });
  expect(made.questionCount).toBe(2);
  expect(made.link).toBe(`${origin}/?quiz=${made.id}`);
  const stored = await env.DB.prepare(
    "SELECT owner_id, workspace_id, visibility, cover FROM quiz WHERE id = ?",
  )
    .bind(made.id)
    .first();
  expect(stored).toEqual({
    owner_id: ada.id,
    workspace_id: ada.home,
    visibility: "private",
    cover: "space",
  });

  const read = await use(pass, "read_quiz", { id: made.id });
  expect(read.version).toBe(made.version);
  expect(read.questions[0]).toMatchObject({
    number: 1,
    correctAnswer: "Mars",
    seconds: 20,
  });
  expect([...read.questions[0].wrongAnswers].sort()).toEqual(
    [...question.wrongAnswers].sort(),
  );

  const [first, second] = read.questions;
  const changed = await use(pass, "change_quiz", {
    id: made.id,
    version: read.version,
    title: "Planets",
    questions: [
      {
        id: second.id,
        correctAnswer: "The Sun",
        wrongAnswers: ["Earth", "The Moon", "Polaris"],
      },
    ],
  });
  expect(changed.title).toBe("Planets");
  // What was read before is out of date now.
  const late = { id: made.id, version: read.version };
  expect(
    (await use(pass, "change_quiz", { ...late, title: "Lost" })).problem,
  ).toMatch(/changed since/);
  expect(
    (await use(pass, "add_questions", { ...late, questions: [question] }))
      .problem,
  ).toMatch(/changed since/);
  const longer = await use(pass, "add_questions", {
    id: made.id,
    version: changed.version,
    questions: [question],
  });
  expect(longer.questionCount).toBe(3);
  const after = await use(pass, "read_quiz", { id: made.id });
  expect(after.title).toBe("Planets");
  expect(after.questions[0]).toEqual(first);
  expect(after.questions[1].correctAnswer).toBe("The Sun");
  expect(after.questions[1].prompt).toBe("Which is red?");
  const { quizzes } = await use(pass, "list_quizzes");
  expect(quizzes).toHaveLength(1);
  expect(quizzes[0].workspace).toBe("ada's classroom");
});

test("mistakes in questions are explained and nothing is saved", async () => {
  const ada = await teacher("ada");
  const { access_token: pass } = await connect(ada, everything);
  expect(
    (
      await use(pass, "create_quiz", {
        title: "Twins",
        questions: [{ ...question, wrongAnswers: ["mars", "Venus", "Earth"] }],
      })
    ).problem,
  ).toMatch(/must be different/);
  const made = await use(pass, "create_quiz", {
    title: "Fine",
    questions: [question],
  });
  const at = { id: made.id, version: made.version };
  for (const [name, args, expected] of [
    ["change_quiz", { questions: [{ id: "none" }] }, /no question/],
    ["read_quiz", { id: made.id, fromQuestion: 9 }, /only 1/],
    [
      "add_questions",
      { questions: Array(100).fill(question) },
      /100 questions/,
    ],
  ] as const)
    expect((await use(pass, name, { ...at, ...args })).problem).toMatch(
      expected,
    );
  const { questions } = await use(pass, "read_quiz", { id: made.id });
  expect(
    (
      await use(pass, "change_quiz", {
        ...at,
        questions: [{ id: questions[0].id, correctAnswer: "Pluto" }],
      })
    ).problem,
  ).toMatch(/all three/);
  expect((await use(pass, "read_quiz", { id: made.id })).version).toBe(
    made.version,
  );
});

test("an app sees only the quizzes its own teacher wrote", async () => {
  const ada = await teacher("ada");
  const ben = await teacher("ben");
  const mine = await connect(ada, everything);
  const his = await connect(ben, everything);
  const made = await use(his.access_token, "create_quiz", {
    title: "Ben’s",
    questions: [question],
  });
  // Even one shared with a workspace that both belong to.
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO member(id,organization_id,user_id,role,created_at) VALUES('guest',?,?,'teacher',0)",
    ).bind(ben.home, ada.id),
    env.DB.prepare("UPDATE quiz SET visibility = 'workspace'"),
  ]);
  const pass = mine.access_token;
  expect((await use(pass, "list_quizzes")).quizzes).toEqual([]);
  for (const [name, args] of [
    ["read_quiz", {}],
    ["change_quiz", { version: made.version, title: "Taken" }],
    ["add_questions", { version: made.version, questions: [question] }],
  ] as const)
    expect((await use(pass, name, { id: made.id, ...args })).problem).toMatch(
      /no quiz/,
    );
  // New quizzes go to the teacher's own classroom, not the one they joined.
  await use(pass, "create_quiz", { title: "Ada’s", questions: [question] });
  const row = await env.DB.prepare(
    "SELECT workspace_id FROM quiz WHERE owner_id = ?",
  )
    .bind(ada.id)
    .first<{ workspace_id: string }>();
  expect(row?.workspace_id).toBe(ada.home);
  // Leaving a workspace also takes what was written there out of reach.
  await env.DB.prepare(
    "DELETE FROM member WHERE user_id = ? AND organization_id = ?",
  )
    .bind(ben.id, ben.home)
    .run();
  expect((await call(his.access_token, "tools/list")).response.status).toBe(
    401,
  );
});

test("new quizzes go to the space chosen for that app, while it lasts", async () => {
  const ada = await teacher("ada");
  const ben = await teacher("ben");
  const pass = (await connect(ada, everything)).access_token;
  await expect(
    chooseSpace(database(), ada.id, claude, ben.home),
  ).rejects.toThrow("you belong to");
  await env.DB.prepare(
    "INSERT INTO member(id,organization_id,user_id,role,created_at) VALUES('guest',?,?,'teacher',0)",
  )
    .bind(ben.home, ada.id)
    .run();
  const save = async (title: string) =>
    (await use(pass, "create_quiz", { title, questions: [question] }))
      .workspace as string;
  expect(await save("First")).toMatch(/^ada/);
  await chooseSpace(database(), ada.id, claude, ben.home);
  expect(await connectionsOf(database(), ada.id)).toMatchObject([
    { app: claude, space: ben.home },
  ]);
  expect(await save("Second")).toMatch(/^ben/);
  const second = await env.DB.prepare(
    "SELECT workspace_id, visibility FROM quiz WHERE title = 'Second'",
  ).first();
  expect(second).toEqual({ workspace_id: ben.home, visibility: "private" });
  // Having left, the teacher's own classroom is used again.
  await env.DB.prepare("DELETE FROM member WHERE id = 'guest'").run();
  expect(await save("Third")).toMatch(/^ada/);
  await disconnect(database(), ada.id, claude);
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS n FROM ai_app_space").first("n"),
  ).toBe(0);
});

test("read only means read only", async () => {
  const ada = await teacher("ada");
  const { access_token: pass } = await connect(ada, `${READ} ${STAY}`);
  const tools = (await call(pass, "tools/list")).body.result.tools;
  expect(tools).toHaveLength(2);
  const { body } = await call(pass, "tools/call", {
    name: "create_quiz",
    arguments: { title: "No", questions: [question] },
  });
  expect(Boolean(body.error ?? body.result.isError)).toBe(true);
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS n FROM quiz").first("n"),
  ).toBe(0);
});

test("disconnecting works at once and can't be undone by the app", async () => {
  const ada = await teacher("ada");
  const first = await connect(ada, everything);
  const refresh = (refresh_token: string) =>
    token({ grant_type: "refresh_token", client_id: claude, refresh_token });
  const { status, body: second } = await refresh(first.refresh_token);
  expect(status).toBe(200);
  expect(await connectionsOf(database(), ada.id)).toMatchObject([
    { app: claude, name: "Claude", access: "change" },
  ]);
  await disconnect(database(), ada.id, claude);
  for (const { access_token } of [first, second]) {
    const { response } = await call(access_token, "tools/list");
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toMatch(
      /resource_metadata=/,
    );
  }
  expect((await refresh(second.refresh_token)).body.error).toBe(
    "invalid_grant",
  );
  expect(await connectionsOf(database(), ada.id)).toEqual([]);
});

test("nobody else can ask, or change what was asked", async () => {
  const ada = await teacher("ada");
  for (const app of ["https://evil.test/claude", "claude"])
    expect((await ask(ada, { app })).location).not.toMatch(
      /ai-apps\/ask|code=/,
    );
  expect(asked.some((url) => url.includes("evil.test"))).toBe(false);
  await expect(fetchAppDetails("https://evil.test/")).rejects.toThrow();
  expect(
    (await ask(ada, { to: "https://evil.test/callback" })).location,
  ).not.toMatch(/evil\.test|ai-apps\/ask/);

  const good = handedOver((await ask(ada)).location);
  const altered = good.replace("claude.ai%2Fapi", "evil.test%2Fapi");
  expect(altered).not.toBe(good);
  expect((await decide(ada, altered, { accept: true })).status).toBeGreaterThan(
    399,
  );
  expect(
    (await decide(ada, good, { accept: true }, "https://evil.test")).status,
  ).toBe(403);
  const no = await decide(ada, good, { accept: false });
  expect(((await no.json()) as { url: string }).url).toMatch(
    /^https:\/\/claude\.ai\/.*error=access_denied/,
  );
  expect(await connectionsOf(database(), ada.id)).toEqual([]);
  // A signed-in page must not be able to get a pass for itself.
  expect(
    (await auth("/token", { headers: { cookie: ada.cookie } })).status,
  ).toBe(404);
});

test("ChatGPT works although its site turns our server away", async () => {
  const ada = await teacher("ada");
  const { access_token: pass } = await connect(ada, everything, {
    app: chatgpt,
    to: "https://chatgpt.com/connector_platform_oauth_redirect",
  });
  expect((await use(pass, "list_quizzes")).quizzes).toEqual([]);
});

test("other apps can sign themselves up only for places we know", async () => {
  const register = async (body: object) => {
    const response = await auth("/oauth2/register", {
      method: "POST",
      body: JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as any };
  };
  for (const redirect_uris of [
    ["https://evil.test/callback"],
    ["http://localhost:1/callback", "https://evil.test/"],
    ["https://grok.com.evil.test/connectors/oauth/callback"],
    [],
  ])
    expect((await register({ redirect_uris })).status).toBe(400);
  const local = "http://127.0.0.1:4312/callback";
  const { status, body } = await register({
    redirect_uris: [local],
    client_name: "My\u202eagent",
    logo_uri: "https://evil.test/logo.png",
  });
  expect(status).toBeLessThan(300);
  expect(body.logo_uri).toBeUndefined();
  expect(appOf(body.client_id, local)?.sendsTo).toBe(
    "a program on this computer",
  );
  const ada = await teacher("ada");
  await connect(ada, everything, { app: body.client_id, to: local });
  expect(await connectionsOf(database(), ada.id)).toMatchObject([
    { name: "My agent (on a computer)" },
  ]);

  // Those nobody uses are forgotten after a week.
  await register({ redirect_uris: [local] });
  await forgetUnused(database(), new Date(Date.now() + 8 * 86_400_000));
  const { results } = await env.DB.prepare(
    "SELECT client_id FROM oauth_client",
  ).all<{ client_id: string }>();
  expect(results.map((row) => row.client_id)).toEqual([body.client_id]);
});

test("a runaway app is stopped, and can't fill the site", async () => {
  const ada = await teacher("ada");
  const { access_token: pass } = await connect(ada, everything);
  await env.DB.prepare(
    "INSERT INTO quiz(id,owner_id,workspace_id,title,description,cover,questions,created_at,updated_at) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?3) SELECT 'quiz-' || i, ?1, ?2, 'Quiz', '', 'space', '[]', 0, 0 FROM n",
  )
    .bind(ada.id, ada.home, MOST_QUIZZES)
    .run();
  const page = await use(pass, "list_quizzes");
  expect(page.quizzes).toHaveLength(50);
  expect(page.nextPage).toBe(2);
  expect(
    (await use(pass, "create_quiz", { title: "More", questions: [question] }))
      .problem,
  ).toMatch(/500 quizzes/);
  await env.DB.prepare(
    "UPDATE quiz_ai_usage SET generation_count = ? WHERE scope_type = 'ai-app'",
  )
    .bind(AI_APP_REQUESTS_A_DAY)
    .run();
  expect((await call(pass, "tools/list")).response.status).toBe(429);
});

test("deleting an account disconnects its apps", async () => {
  const ada = await teacher("ada");
  const { access_token: pass } = await connect(ada, everything);
  expect((await call(pass, "tools/list")).response.status).toBe(200);
  await deleteTeacher(env.DB, ada.id);
  expect((await call(pass, "tools/list")).response.status).toBe(401);
  for (const table of ["oauth_consent", "oauth_refresh_token", "quiz_ai_usage"])
    expect(
      await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first("n"),
      table,
    ).toBe(0);
});

test("other installations stay closed unless their owner opens them", async () => {
  Object.assign(env, { FUNKWIZ_MODE: "personal" });
  try {
    expect((await call(null, "tools/list")).response.status).toBe(404);
    expect(askResponse(new Request(`${origin}/api/ai-apps/ask`)).status).toBe(
      404,
    );
    expect(
      aiAppDiscovery(
        new Request(`${origin}/.well-known/oauth-protected-resource`),
      ),
    ).toBeUndefined();
    expect(
      (await auth("/oauth2/register", { method: "POST", body: "{}" })).status,
    ).toBe(404);
    Object.assign(env, { AI_APPS_ENABLED: "true" });
    expect((await call(null, "tools/list")).response.status).toBe(401);
  } finally {
    Object.assign(env, { FUNKWIZ_MODE: "hosted", AI_APPS_ENABLED: undefined });
  }
});

test("only exact places get an answer", () => {
  expect(Object.keys(APPS)).toContain(claude);
  for (const bad of [
    "https://chatgpt.com/connector/oauth/../../evil",
    "https://chatgpt.com/g/callback",
    "http://localhost.evil.test/callback",
    "http://192.168.1.4/callback",
  ])
    expect(appAt(bad), bad).toBeUndefined();
});
