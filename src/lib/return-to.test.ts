import { test } from "node:test";
import assert from "node:assert/strict";
import { returnAfterSignUp, returnTo } from "./return-to";

test("signing in only returns to our own pages", () => {
  const asked = `/connect?${new URLSearchParams({ request: "client_id=https%3A%2F%2Fclaude.ai&scope=a+b&sig=x%2By%3D" })}`;
  const quiz = `/?quiz=${crypto.randomUUID()}`;
  assert.equal(returnTo(asked), asked);
  assert.equal(returnTo(quiz), quiz);
  const join = `/join-team?token=${"a".repeat(43)}`;
  assert.equal(returnTo(join), join);
  assert.equal(returnTo("/new-organization"), "/new-organization");
  const origin = "https://quiz.example.test";
  assert.equal(returnAfterSignUp(origin + join, origin), join);
  assert.equal(returnAfterSignUp(join, origin), join);
  assert.equal(returnAfterSignUp(`${origin}/`, origin), undefined);
  assert.equal(
    returnAfterSignUp(`https://evil.test${join}`, origin),
    undefined,
  );
  assert.equal(returnAfterSignUp(null, origin), undefined);
  for (const bad of [
    `${join}&next=https://evil.test`,
    "/join-team?token=short",
    "/new-organization?next=//evil.test",
    "https://evil.test/connect?request=a",
    "//evil.test/?quiz=a",
    "/\\evil.test",
    "/connect",
    "/connect?request=a#//evil.test",
    "/connect?request=a&next=https://evil.test",
    "/reports",
    "javascript:alert(1)",
    ["/connect?request=a"],
    undefined,
  ])
    assert.equal(returnTo(bad), undefined);
});
