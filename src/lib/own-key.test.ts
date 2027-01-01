import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  forgetOwnKey,
  ownKeySchema,
  readOwnKey,
  saveOwnKey,
  type OwnKey,
} from "./own-key";
import { generateWithOwnKey, OwnKeyError } from "./quiz-ai-claude.server";

const own: OwnKey = {
  model: "claude-opus-5-6",
  // Made up, and joined here so that secret scanners don’t take it for a real one.
  key: ["sk", "ant", "not", "a", "real", "key", "1234"].join("-"),
};
const draft = {
  title: "Plants",
  description: "",
  questions: [
    {
      prompt: "What do plants absorb?",
      answers: ["Light", "Sand", "Iron", "Glass"],
      correctIndex: 0,
    },
  ],
};
const input = {
  sourceText: "Plants absorb light.",
  images: [{ name: "leaf.png", mimeType: "image/png" as const, data: "aGk=" }],
  audience: "Ages 11",
  questionCount: 1,
  difficulty: "introductory" as const,
};
const reply = (text: string, stop_reason = "end_turn") =>
  Response.json({
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: own.model,
    content: text ? [{ type: "text", text }] : [],
    stop_reason,
    usage: { input_tokens: 1, output_tokens: 1 },
  });
const withReply = (respond: () => Response) =>
  generateWithOwnKey(own, input, (async () => respond()) as never);

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  Object.assign(globalThis, {
    localStorage: {
      getItem: (name: string) => kept.get(name) ?? null,
      setItem: (name: string, value: string) => kept.set(name, value),
      removeItem: (name: string) => kept.delete(name),
    },
  });
});

test("a key works only for the teacher who added it", () => {
  assert.equal(saveOwnKey("ada", own), true);
  assert.deepEqual(readOwnKey("ada"), own);
  assert.equal(readOwnKey("ben"), null);
  assert.equal(kept.size, 0);
  saveOwnKey("ada", own);
  forgetOwnKey();
  assert.equal(readOwnKey("ada"), null);
});

test("only Claude keys and offered models are accepted", () => {
  const accepts = (value: object) =>
    ownKeySchema.safeParse({ ...own, ...value }).success;
  assert.equal(accepts({}), true);
  assert.equal(accepts({ key: "sk-proj-from-somewhere-else" }), false);
  assert.equal(accepts({ key: "sk-ant-with\r\nheader: x" }), false);
  assert.equal(accepts({ model: "claude-unknown" }), false);
});

test("a draft is asked for with the teacher's key and checked", async () => {
  const sent: { url: string; headers: Headers; body: any }[] = [];
  const result = await generateWithOwnKey(own, input, (async (
    url: string,
    init: RequestInit,
  ) => {
    sent.push({
      url: String(url),
      headers: new Headers(init.headers),
      body: JSON.parse(String(init.body)),
    });
    return reply(JSON.stringify(draft));
  }) as never);
  assert.deepEqual(result, draft);
  assert.equal(sent.length, 1);
  const { url, headers, body } = sent[0]!;
  assert.equal(new URL(url).origin, "https://api.anthropic.com");
  assert.equal(headers.get("authorization"), `Bearer ${own.key}`);
  assert.equal(JSON.stringify(body).includes(own.key), false);
  assert.equal(body.model, own.model);
  // Current models refuse these.
  assert.equal("temperature" in body || "thinking" in body, false);
  assert.equal(body.messages[0].content[0].type, "image");
  assert.match(body.messages[0].content[1].text, /Plants absorb light/);
  assert.equal(body.output_config.format.type, "json_schema");
});

test("refusals and broken answers never become a quiz", async () => {
  await assert.rejects(
    withReply(() => reply("", "refusal")),
    /declined/,
  );
  const cases: [string, string?][] = [
    ['{"title":"Pla', "max_tokens"],
    ["", "schema_enforcement_failed"],
    [JSON.stringify({ ...draft, questions: [] })],
  ];
  for (const [text, stop] of cases)
    await assert.rejects(
      withReply(() => reply(text, stop)),
      /valid quiz draft/,
    );
});

test("errors explain what to do and never repeat the key", async () => {
  for (const [status, expected] of [
    [401, /did not accept/],
    [404, /Choose another/],
    [429, /reached its limit/],
    [529, /busy/],
    [400, /credit/],
  ] as const)
    await assert.rejects(
      withReply(() =>
        Response.json(
          { type: "error", error: { type: "x", message: `bad ${own.key}` } },
          { status, headers: { "retry-after-ms": "1" } },
        ),
      ),
      (error: Error) =>
        error instanceof OwnKeyError &&
        expected.test(error.message) &&
        !JSON.stringify([error.message, error.stack, error.cause]).includes(
          own.key,
        ),
    );
});
