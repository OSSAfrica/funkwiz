import { test } from "node:test";
import assert from "node:assert/strict";
import { ownPhoto, parsePhoto } from "./avatar";

const jpeg = `data:image/jpeg;base64,/9j/${"A".repeat(400)}==`;

test("only an uploaded JPEG replaces the generated avatar", () => {
  assert.equal(ownPhoto(jpeg), jpeg);
  for (const image of [
    null,
    undefined,
    "",
    "https://lh3.googleusercontent.com/a/photo",
    "data:image/svg+xml;base64,PHN2Zz4=",
    "data:image/jpeg;base64,PHN2Zz4=",
    `${jpeg}" onerror="alert(1)`,
    `data:image/jpeg;base64,/9j/${"A".repeat(60_000)}`,
  ])
    assert.equal(ownPhoto(image), null);
});

test("saving accepts an own picture or its removal and nothing else", () => {
  assert.equal(parsePhoto(jpeg), jpeg);
  assert.equal(parsePhoto(null), null);
  for (const value of [undefined, 1, {}, "https://example.test/me.jpg"])
    assert.throws(() => parsePhoto(value), /Choose a smaller/);
});
