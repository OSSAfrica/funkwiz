import { test } from "node:test";
import assert from "node:assert/strict";
import { covers, parseQuiz, suggestCover } from "./quiz";

test("covers follow the topic using whole words", () => {
  for (const [title, cover] of [
    ["Fractions for beginners", "numbers"],
    ["The water cycle and our oceans", "ocean"],
    ["Our Solar System", "space"],
    ["Ancient Egypt", "history"],
    ["Poetry warm-up", "stories"],
    ["Football legends", "sport"],
  ])
    assert.equal(suggestCover(title), cover, title);
  // "start" and "party" contain "art"; the description decides instead.
  assert.equal(suggestCover("Start the party", "Simple chemistry"), "science");
});
test("unclear topics vary but stay stable", () => {
  const titles = Array.from({ length: 60 }, (_, index) => `Round ${index}`);
  const chosen = titles.map((title) => suggestCover(title));
  assert.deepEqual(
    chosen,
    titles.map((title) => suggestCover(title)),
  );
  assert.ok(new Set(chosen).size > covers.length / 2);
});
test("a chosen cover is kept and an unknown one is replaced", () => {
  const quiz = (cover?: string) =>
    parseQuiz({
      title: "Fractions",
      cover,
      questions: [
        {
          prompt: "1+1?",
          answers: ["1", "2", "3", "4"],
          correctIndex: 1,
          duration: 20,
        },
      ],
    }).cover;
  assert.equal(quiz("music"), "music");
  assert.equal(quiz("dinosaurs"), "numbers");
  assert.equal(quiz(), "numbers");
});
