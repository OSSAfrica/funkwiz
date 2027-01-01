import { test } from "node:test";
import assert from "node:assert/strict";
import { generateQuizDraftInputSchema, quizDraftOutputSchema } from "./quiz-ai";
import { extractSourceFiles } from "./quiz-source-files";

const input = { questionCount: 5, difficulty: "introductory" };
const image = { name: "board.jpg", mimeType: "image/jpeg", data: "abc" };

test("generation needs enough source text or an image", () => {
  const accepts = (value: object) =>
    generateQuizDraftInputSchema.safeParse({ ...input, ...value }).success;
  assert.equal(accepts({ sourceText: "Too short" }), false);
  assert.equal(accepts({ sourceText: " ".repeat(60) }), false);
  assert.equal(accepts({ sourceText: "a".repeat(40) }), true);
  assert.equal(accepts({ images: [image] }), true);
  assert.equal(accepts({ sourceText: "a".repeat(24_001) }), false);
  assert.equal(accepts({ images: Array(5).fill(image) }), false);
  assert.equal(
    accepts({
      images: Array(4).fill({ ...image, data: "a".repeat(1_100_000) }),
    }),
    false,
  );
});

test("drafts must have exactly four answers and a valid correct answer", () => {
  const accepts = (question: object) =>
    quizDraftOutputSchema.safeParse({
      title: "Plants",
      description: "",
      questions: [
        {
          prompt: "What do plants absorb?",
          answers: ["Light", "Sand", "Iron", "Glass"],
          correctIndex: 0,
          ...question,
        },
      ],
    }).success;
  assert.equal(accepts({}), true);
  assert.equal(accepts({ answers: ["Light", "Sand"] }), false);
  assert.equal(accepts({ correctIndex: 4 }), false);
});

test("source files are combined and labelled, including spreadsheets", async () => {
  const XLSX = await import("xlsx");
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet([
      ["Planet", "Moons"],
      ["Mars", 2],
    ]),
    "Space",
  );
  const text = await extractSourceFiles([
    new File(["Lesson notes"], "notes.txt"),
    new File(
      [XLSX.write(book, { type: "array", bookType: "xlsx" })],
      "planets.xlsx",
    ),
  ]);
  assert.equal(
    text,
    "Source file: notes.txt\nLesson notes\n\nSource file: planets.xlsx\nSheet: Space\nPlanet\tMoons\nMars\t2",
  );
});

test("unsupported, empty, numerous and oversized sources are rejected", async () => {
  const file = (body: string, name = "notes.txt") => new File([body], name);
  await assert.rejects(
    extractSourceFiles([file("x", "movie.mp4")]),
    /not a supported source/,
  );
  await assert.rejects(extractSourceFiles([file("  ")]), /No selectable text/);
  await assert.rejects(
    extractSourceFiles(Array.from({ length: 11 }, () => file("x"))),
    /up to 10 source files/,
  );
  await assert.rejects(
    extractSourceFiles([file("a".repeat(24_001))]),
    /exceeds 24,000 characters/,
  );
});
