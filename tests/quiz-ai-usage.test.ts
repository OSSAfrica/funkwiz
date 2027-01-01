/// <reference types="@cloudflare/vitest-plugin/types" />
import { beforeAll, beforeEach, expect, test } from "vitest";
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import {
  HOSTED_DAILY_LIMIT,
  HOSTED_TOTAL_DAILY_LIMIT,
  aiUsageToday,
  configuredDailyLimit,
  reserveDailyGeneration,
  reserveGeneration,
  usageScope,
} from "../src/lib/quiz-ai-usage.server";

const teacher = { type: "user", id: "teacher-1" } as const;
const noon = Date.UTC(2026, 0, 10, 12);
const day = 24 * 60 * 60 * 1000;

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});
beforeEach(async () => {
  await env.DB.prepare("DELETE FROM quiz_ai_usage").run();
});

test("a burst of simultaneous requests cannot exceed the daily limit", async () => {
  const results = await Promise.all(
    Array.from({ length: 10 }, () =>
      reserveDailyGeneration(env.DB, teacher, 3, noon),
    ),
  );
  expect(results.filter(Boolean)).toHaveLength(3);
  expect(await aiUsageToday(env.DB, teacher, noon)).toBe(3);
});

test("the allowance resets on the next UTC day", async () => {
  expect(await reserveDailyGeneration(env.DB, teacher, 1, noon)).toBeTruthy();
  expect(await reserveDailyGeneration(env.DB, teacher, 1, noon)).toBeNull();
  expect(await aiUsageToday(env.DB, teacher, noon + day)).toBe(0);
  expect(await reserveDailyGeneration(env.DB, teacher, 1, noon + day)).toEqual({
    generation_count: 1,
  });
});

test("zero is unlimited but still counted", async () => {
  for (let i = 0; i < 5; i++)
    expect(await reserveDailyGeneration(env.DB, teacher, 0, noon)).toBeTruthy();
  expect(await aiUsageToday(env.DB, teacher, noon)).toBe(5);
});

test("teachers and workspaces have separate allowances", async () => {
  const user = { id: "shared-id" };
  const personal = usageScope({ workspaceId: null, user });
  const workspace = usageScope({ workspaceId: "shared-id", user });
  expect(personal).toEqual({ type: "user", id: "shared-id" });
  expect(workspace).toEqual({ type: "workspace", id: "shared-id" });
  await reserveDailyGeneration(env.DB, personal, 1, noon);
  expect(await reserveDailyGeneration(env.DB, personal, 1, noon)).toBeNull();
  expect(await reserveDailyGeneration(env.DB, workspace, 1, noon)).toBeTruthy();
});

test("hosted installations are capped unless the operator sets a limit", () => {
  expect(configuredDailyLimit(undefined, true)).toBe(HOSTED_DAILY_LIMIT);
  expect(configuredDailyLimit("0", true)).toBe(HOSTED_DAILY_LIMIT);
  expect(configuredDailyLimit("50", true)).toBe(50);
  expect(configuredDailyLimit("0")).toBe(0);
});

test("malformed limits fail instead of becoming unlimited", () => {
  expect(configuredDailyLimit(undefined)).toBe(0);
  expect(configuredDailyLimit(" 25 ")).toBe(25);
  for (const raw of ["-1", "1.5", "lots", "1000001"])
    expect(() => configuredDailyLimit(raw)).toThrow("must be an integer");
});

test("many workspaces together cannot exceed the installation limit", async () => {
  const workspaces = Array.from({ length: 10 }, (_, index) => ({
    type: "workspace" as const,
    id: `workspace-${index}`,
  }));
  const limits = { scope: 5, total: 4 };
  const results = await Promise.all(
    workspaces.map((scope) => reserveGeneration(env.DB, scope, limits, noon)),
  );
  expect(results.filter((result) => result === "reserved")).toHaveLength(4);
  expect(results.filter((result) => result === "total-limit")).toHaveLength(6);

  const late = { type: "workspace", id: "late" } as const;
  expect(await reserveGeneration(env.DB, late, limits, noon)).toBe(
    "total-limit",
  );
  expect(await aiUsageToday(env.DB, late, noon)).toBe(0);
  expect(await reserveGeneration(env.DB, late, limits, noon + day)).toBe(
    "reserved",
  );
});

test("a workspace at its own limit does not use up the installation total", async () => {
  const limits = { scope: 1, total: 2 };
  const other = { type: "workspace", id: "other" } as const;
  expect(await reserveGeneration(env.DB, teacher, limits, noon)).toBe(
    "reserved",
  );
  for (let index = 0; index < 3; index++)
    expect(await reserveGeneration(env.DB, teacher, limits, noon)).toBe(
      "scope-limit",
    );
  expect(await reserveGeneration(env.DB, other, limits, noon)).toBe("reserved");
});

test("only hosted installations get a default total", () => {
  expect(configuredDailyLimit(undefined, true, HOSTED_TOTAL_DAILY_LIMIT)).toBe(
    200,
  );
  expect(configuredDailyLimit(undefined, false, HOSTED_TOTAL_DAILY_LIMIT)).toBe(
    0,
  );
});

test("drafts with a teacher's own key are counted apart from the built-in AI", async () => {
  const ownKey = { type: "own-key", id: teacher.id } as const;
  expect(await reserveDailyGeneration(env.DB, ownKey, 1, noon)).toBeTruthy();
  expect(await reserveDailyGeneration(env.DB, ownKey, 1, noon)).toBeNull();
  expect(await aiUsageToday(env.DB, teacher, noon)).toBe(0);
  expect(
    await reserveGeneration(env.DB, teacher, { scope: 1, total: 1 }, noon),
  ).toBe("reserved");
});
