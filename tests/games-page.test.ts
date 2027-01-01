/// <reference types="@cloudflare/vitest-plugin/types" />
import { beforeAll, expect, test } from "vitest";
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { database } from "../src/lib/auth.server";
import { deleteReport, gamesPage } from "../src/lib/live/games.server";

const now = new Date("2027-01-01T12:00:00Z");
const scope = (
  id: string,
  workspaceId: string | null,
  role: string | null,
) => ({
  user: { id },
  workspaceId,
  role,
});
const read = (who: ReturnType<typeof scope>, page = 1, size = 12) =>
  gamesPage(database(), who, { page, size }, now);
const insert = (
  id: string,
  owner: string,
  workspace: string | null,
  status = "finished",
  createdAt = 0,
  expiresAt = now.getTime() + 1000,
) =>
  env.DB.prepare(
    "INSERT INTO live_session(id,owner_id,workspace_id,code,title,status,created_at,expires_at,report) VALUES(?,?,?,'123456',?,?,?,?,?)",
  ).bind(
    id,
    owner,
    workspace,
    id,
    status,
    createdAt,
    expiresAt,
    status === "finished" ? "{}" : null,
  );

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.batch([
    ...["ada", "ben"].map((id) =>
      env.DB.prepare(
        "INSERT INTO user(id,name,email,email_verified,created_at,updated_at) VALUES(?,?,?,1,0,0)",
      ).bind(id, id, `${id}@example.test`),
    ),
    ...["one", "two"].map((id) =>
      env.DB.prepare(
        "INSERT INTO organization(id,name,slug,created_at) VALUES(?,?,?,0)",
      ).bind(id, id, id),
    ),
    // Equal timestamps: pages must still neither repeat nor skip a game.
    ...Array.from({ length: 25 }, (_, index) =>
      insert(`personal-${index}`, "ada", null, "finished", 5),
    ),
    insert("open", "ada", "one", "lobby", 3),
    insert("expired", "ada", "one", "active", 2, now.getTime() - 1),
    insert("ben-report", "ben", "one", "finished", 1),
    insert("ben-open", "ben", "one", "active", 4),
    insert("other-workspace", "ben", "two", "finished", 9),
  ]);
});

test("pages cover every game exactly once and out-of-range pages are clamped", async () => {
  const ada = scope("ada", null, null);
  const pages = await Promise.all([1, 2, 3].map((page) => read(ada, page)));
  expect(pages.map((page) => page.games.length)).toEqual([12, 12, 1]);
  expect(
    new Set(pages.flatMap((page) => page.games.map((game) => game.id))).size,
  ).toBe(25);
  expect(pages[0]).toMatchObject({ total: 25, pageCount: 3, open: 0 });
  expect((await read(ada, 99)).page).toBe(3);
  expect(await read(scope("ben", null, null))).toMatchObject({
    games: [],
    total: 0,
    page: 1,
    pageCount: 1,
  });
});

test("workspace roles decide which games are listed and counted", async () => {
  const ids = async (who: ReturnType<typeof scope>) =>
    (await read(who)).games.map((game) => game.id);
  expect(await ids(scope("ada", "one", "teacher"))).toEqual([
    "open",
    "expired",
  ]);
  expect(await ids(scope("ada", "one", "owner"))).toEqual([
    "open",
    "expired",
    "ben-report",
  ]);
  expect(await ids(scope("ada", "two", "teacher"))).toEqual([]);
  const mine = await read(scope("ada", "one", "owner"));
  expect(mine.open).toBe(1);
  expect(mine.games.map((game) => game.expired)).toEqual([false, true, false]);
});

test("only the host or a workspace manager can delete a finished report", async () => {
  const discarded: string[] = [];
  const remove = (who: ReturnType<typeof scope>, id: string) =>
    deleteReport(database(), who, id, async (_code, session) => {
      discarded.push(session);
    });
  const exists = (id: string) =>
    env.DB.prepare("SELECT 1 FROM live_session WHERE id = ?").bind(id).first();
  for (const [who, id] of [
    [scope("ada", "one", "teacher"), "ben-report"],
    [scope("ada", "two", "owner"), "ben-report"],
    [scope("ada", "one", "owner"), "other-workspace"],
    [scope("ada", "one", "owner"), "ben-open"],
    [scope("ben", null, null), "personal-0"],
  ] as const)
    expect(await remove(who, id), id).toBe(false);
  expect(discarded).toEqual([]);

  // A room that cannot be cleared keeps its report, so deletion can be retried.
  await expect(
    deleteReport(
      database(),
      scope("ada", "one", "admin"),
      "ben-report",
      async () => {
        throw new Error("room unavailable");
      },
    ),
  ).rejects.toThrow();
  expect(await exists("ben-report")).not.toBeNull();

  expect(await remove(scope("ada", "one", "admin"), "ben-report")).toBe(true);
  expect(await remove(scope("ada", null, null), "personal-0")).toBe(true);
  expect(await exists("ben-report")).toBeNull();
  expect(await exists("personal-0")).toBeNull();
  expect(discarded).toEqual(["ben-report", "personal-0"]);
  const audit = await env.DB.prepare(
    "SELECT actor_id, subject_id FROM workspace_audit WHERE action = 'report.deleted'",
  ).all();
  expect(audit.results).toEqual([
    { actor_id: "ada", subject_id: "ben-report" },
  ]);
});
