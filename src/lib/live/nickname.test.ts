import { test } from "node:test";
import assert from "node:assert/strict";
import { nickname } from "./protocol";

test("accepts names with apostrophes and combining marks", () => {
  for (const name of [
    "Ng'ang'a",
    "N'Golo",
    "Adébáyọ̀",
    "Ọ̀ṣun",
    "प्रिया",
    "Kwame",
  ])
    assert.equal(nickname(name), name.normalize("NFKC"));
});

test("stores curly apostrophes as straight ones", () => {
  assert.equal(nickname("O’Brien"), "O'Brien");
});

test("still rejects markup, symbols and stacked marks", () => {
  for (const name of [
    "<b>Ada</b>",
    "Ada!",
    "Ada\u200bB",
    "Z\u0300\u0301\u0302\u0303o",
  ])
    assert.throws(() => nickname(name));
});
