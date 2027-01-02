import { test } from "node:test";
import assert from "node:assert/strict";
import { returnTo } from "./return-to";

test("signing in only returns to our own pages", () => {
  const asked = `/connect?${new URLSearchParams({ request: "client_id=https%3A%2F%2Fclaude.ai&scope=a+b&sig=x%2By%3D" })}`;
  const quiz = `/?quiz=${crypto.randomUUID()}`;
  assert.equal(returnTo(asked), asked);
  assert.equal(returnTo(quiz), quiz);
  for (const bad of [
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
