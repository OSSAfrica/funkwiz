import { test } from "node:test";
import assert from "node:assert/strict";
import {
  invitedEmails,
  organizationNameProblem,
  schoolDomain,
} from "./organization-policy";

test("names cannot carry links into invitation emails", () => {
  for (const good of [
    "Hillside Primary School",
    "St. Mary’s, Accra",
    "École Saint-Joseph",
    "مدرسة النور",
    "Form 3B",
  ])
    assert.equal(organizationNameProblem(good), null, good);
  for (const bad of [
    "",
    "   ",
    "!!!",
    "Win at evil.test",
    "https://evil.test",
    "www.evil",
    "me@evil.test",
    "Bad\u202eschool",
    "<b>School</b>",
    "a".repeat(101),
  ])
    assert.ok(organizationNameProblem(bad), bad);
});
test("only a domain one school could own is accepted", () => {
  assert.equal(schoolDomain(" @Hillside.Example "), "hillside.example");
  assert.equal(schoolDomain("hillside.edu.gh"), "hillside.edu.gh");
  for (const bad of ["gmail.com", "school", "a b.test", "https://a.test", ""])
    assert.equal(schoolDomain(bad), null, bad);
});
test("pasted addresses are split, cleaned and checked", () => {
  const { emails, invalid } = invitedEmails(
    "Ada@school.example, ben@school.example;\n<ada@school.example> oops",
  );
  assert.deepEqual(emails, [
    "ada@school.example",
    "ben@school.example",
    "oops",
  ]);
  assert.deepEqual(invalid, ["oops"]);
});
