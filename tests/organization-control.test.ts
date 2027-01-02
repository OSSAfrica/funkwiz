/// <reference types="@cloudflare/vitest-plugin/types" />
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import {
  cancelClosing,
  changeMember,
  closeDueOrganizations,
  leaveOrganization,
  renameOrganization,
  saveLogo,
  startClosing,
  transferOwnership,
} from "../src/lib/organization-control.server";
import {
  answerJoinRequest,
  askToJoin,
  createJoinLink,
  createOrganization,
  joinRequests,
  lastWorkspace,
  organizationByLink,
  rememberWorkspace,
  standing,
} from "../src/lib/organizations.server";

const DAY = 24 * 60 * 60 * 1000;
const db = () => env.DB;
const run = (sql: string, ...args: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...args)
    .run();
const first = <T>(sql: string, ...args: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...args)
    .first<T>();
let school = "";

async function person(id: string) {
  await run(
    "INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES (?, ?, ?, 1, 0, 0)",
    id,
    id,
    `${id}@example.test`,
  );
  await run(
    "INSERT INTO organization (id, name, slug, created_at) VALUES (?1, 'Home', ?1, 0)",
    `home-${id}`,
  );
  await run(
    "INSERT INTO hosted_tenant (user_id, organization_id, plan, created_at) VALUES (?, ?, 'free', 0)",
    id,
    `home-${id}`,
  );
  await join(`home-${id}`, id, "owner");
}
const join = (workspace: string, user: string, role = "teacher") =>
  run(
    "INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (?, ?, ?, ?, 0)",
    `${workspace}:${user}`,
    workspace,
    user,
    role,
  );
const memberOf = async (user: string, workspace = school) =>
  (await first<{ id: string; role: string }>(
    "SELECT id, role FROM member WHERE organization_id = ? AND user_id = ?",
    workspace,
    user,
  )) ?? { id: "", role: null };
const roleOf = async (user: string) => (await memberOf(user)).role;
const quiz = (id: string, owner: string, visibility: string) =>
  run(
    "INSERT INTO quiz (id, owner_id, workspace_id, visibility, title, description, cover, questions, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?1, '', 'lime', '[]', 0, 0)",
    id,
    owner,
    school,
    visibility,
  );
const where = (id: string) =>
  first(
    "SELECT owner_id AS owner, workspace_id AS workspace, visibility FROM quiz WHERE id = ?",
    id,
  );
const game = (id: string, owner: string, status: string, expires = 1) =>
  run(
    "INSERT INTO live_session (id, owner_id, workspace_id, code, title, status, created_at, expires_at, report) VALUES (?1, ?2, ?3, ?1, 'Rivers', ?4, 0, ?5, '{}')",
    id,
    owner,
    school,
    status,
    expires,
  );
const hostOf = async (id: string) =>
  (
    await first<{ owner: string }>(
      "SELECT owner_id AS owner FROM live_session WHERE id = ?",
      id,
    )
  )?.owner;
const activity = async () =>
  (
    await env.DB.prepare(
      "SELECT action, subject_user_id AS who FROM workspace_audit WHERE workspace_id = ? ORDER BY rowid",
    )
      .bind(school)
      .all<{ action: string; who: string | null }>()
  ).results.map(({ action, who }) => (who ? `${action}: ${who}` : action));
const remove = (handOverTo: string | null) =>
  ({ type: "remove", handOverTo }) as const;

beforeAll(() => applyD1Migrations(env.DB, env.TEST_MIGRATIONS));
beforeEach(async () => {
  for (const table of ["quiz", "live_session", "user", "organization"])
    await run(`DELETE FROM ${table}`);
  for (const id of ["ada", "ben", "cleo"]) await person(id);
  school = (
    await createOrganization(db(), "ada", { name: "Hillside", kind: "school" })
  ).id;
  await join(school, "ben");
  await join(school, "cleo", "admin");
});

test("a paused member keeps their place but nothing opens for them", async () => {
  await rememberWorkspace(db(), "ben", school);
  const ben = await memberOf("ben");
  await changeMember(db(), school, "cleo", ben.id, { type: "pause" });
  expect(await roleOf("ben")).toBe("paused");
  expect(await standing(db(), school, "ben")).toBe("paused");
  expect(await lastWorkspace(db(), "ben")).toBeNull();
  const { token } = await createJoinLink(db(), school, "ada");
  const found = (await organizationByLink(db(), token))!;
  expect(await askToJoin(db(), "ben", found, "link")).toBe("paused");

  await changeMember(db(), school, "cleo", ben.id, {
    type: "role",
    role: "teacher",
  });
  expect(await roleOf("ben")).toBe("teacher");
  expect(await activity()).toEqual(
    expect.arrayContaining(["member.paused: ben", "member.let-back-in: ben"]),
  );
});

test("admins can't touch owners, and nobody pauses themselves", async () => {
  const ada = await memberOf("ada");
  const cleo = await memberOf("cleo");
  const refused = (actor: string, id: string, change: object) =>
    expect(
      changeMember(db(), school, actor, id, change as never),
    ).rejects.toThrow();
  await refused("cleo", ada.id, { type: "pause" });
  await refused("cleo", ada.id, remove(null));
  await refused("cleo", cleo.id, { type: "role", role: "owner" });
  await refused("cleo", cleo.id, { type: "pause" });
  await refused("ben", cleo.id, { type: "pause" });
  await refused("ada", ada.id, { type: "role", role: "teacher" });
  // Someone paused has no powers left.
  await changeMember(db(), school, "ada", cleo.id, { type: "pause" });
  await refused("cleo", (await memberOf("ben")).id, remove(null));
  // A guest made owner can't push people out of their own classroom.
  await join("home-ben", "cleo", "owner");
  await expect(
    changeMember(db(), "home-ben", "cleo", "home-ben:ben", remove(null)),
  ).rejects.toThrow();
});

test("removing someone hands their shared work to the chosen colleague", async () => {
  await quiz("draft", "ben", "private");
  await quiz("shared", "ben", "workspace");
  await game("done", "ben", "finished");
  await game("open", "ben", "active");
  const ben = await memberOf("ben");
  // A refused removal moves nothing.
  await expect(
    changeMember(db(), school, "ben", ben.id, remove("cleo")),
  ).rejects.toThrow();
  expect(await where("shared")).toMatchObject({ owner: "ben" });

  await changeMember(db(), school, "ada", ben.id, remove("cleo"));
  expect(await roleOf("ben")).toBeNull();
  expect(await where("draft")).toEqual({
    owner: "ben",
    workspace: "home-ben",
    visibility: "private",
  });
  expect(await where("shared")).toMatchObject({
    owner: "cleo",
    workspace: school,
  });
  expect(await hostOf("done")).toBe("cleo");
  expect(await hostOf("open")).toBe("ben");
  expect(await standing(db(), school, "ben")).toBe("declined");
  expect((await activity()).slice(-2)).toEqual([
    "member.removed: ben",
    "work.handed-over: cleo",
  ]);
  // The list keeps the entry, but not the name of a deleted account.
  await run("DELETE FROM user WHERE id = 'ben'");
  expect(await activity()).toContain("member.removed");
});

test("shared work stays put when nobody, or an outsider, would take it", async () => {
  await quiz("shared", "ben", "workspace");
  await person("outsider");
  await changeMember(
    db(),
    school,
    "ada",
    (await memberOf("ben")).id,
    remove("outsider"),
  );
  expect(await where("shared")).toMatchObject({ owner: "ben" });
});

test("a teacher leaves by themselves, and an owner takes over", async () => {
  await quiz("draft", "ben", "private");
  await quiz("shared", "ben", "workspace");
  await game("open", "ben", "lobby", Date.now() + DAY);
  await expect(leaveOrganization(db(), school, "ben")).rejects.toThrow(
    "Finish or close “Rivers”",
  );
  await run("DELETE FROM live_session");
  await leaveOrganization(db(), school, "ben");
  expect(await roleOf("ben")).toBeNull();
  expect(await where("draft")).toMatchObject({ workspace: "home-ben" });
  expect(await where("shared")).toMatchObject({ owner: "ada" });
  // Unlike someone who was removed, they may ask to come back.
  expect(await standing(db(), school, "ben")).toBe("none");

  await expect(leaveOrganization(db(), school, "ada")).rejects.toThrow(
    "only owner",
  );
  await expect(leaveOrganization(db(), "home-ben", "ben")).rejects.toThrow(
    "own classroom",
  );
});

test("ownership moves in one step", async () => {
  const ben = await memberOf("ben");
  await expect(
    transferOwnership(db(), school, "cleo", ben.id),
  ).rejects.toThrow();
  await expect(
    transferOwnership(db(), school, "ada", (await memberOf("ada")).id),
  ).rejects.toThrow();
  await changeMember(db(), school, "ada", ben.id, { type: "pause" });
  await expect(
    transferOwnership(db(), school, "ada", ben.id),
  ).rejects.toThrow();
  expect(await roleOf("ada")).toBe("owner");

  await transferOwnership(db(), school, "ada", (await memberOf("cleo")).id);
  expect(await roleOf("ada")).toBe("admin");
  expect(await roleOf("cleo")).toBe("owner");
  expect(await roleOf("ben")).toBe("paused");
  expect((await activity()).at(-1)).toBe("ownership.transferred: cleo");
});

test("only an owner changes the name and logo", async () => {
  await expect(
    renameOrganization(db(), school, "cleo", "New name"),
  ).rejects.toThrow("Only an owner");
  await expect(
    renameOrganization(db(), school, "ada", "visit evil.example"),
  ).rejects.toThrow("name only");
  await expect(saveLogo(db(), school, "ben", null)).rejects.toThrow();
  await renameOrganization(db(), school, "ada", "  Riverside  ");
  await saveLogo(db(), school, "ada", "picture");
  expect(
    await first("SELECT name, logo FROM organization WHERE id = ?", school),
  ).toEqual({ name: "Riverside", logo: "picture" });
});

test("closing waits two weeks, can be stopped, then returns quizzes and deletes the rest", async () => {
  const start = Date.now();
  const discard = vi.fn(async () => {});
  await expect(
    startClosing(db(), school, "cleo", "Hillside", start),
  ).rejects.toThrow();
  await expect(
    startClosing(db(), school, "ada", "Hill", start),
  ).rejects.toThrow("doesn’t match");
  await expect(
    startClosing(db(), "home-ada", "ada", "Home", start),
  ).rejects.toThrow();
  const { token } = await createJoinLink(db(), school, "ada");
  await person("dede");
  const open = (await organizationByLink(db(), token))!;
  expect(await askToJoin(db(), "dede", open, "link")).toBe("pending");
  await startClosing(db(), school, "ada", "Hillside", start);
  await expect(
    startClosing(db(), school, "ada", "Hillside", start + DAY),
  ).rejects.toThrow();
  expect(await organizationByLink(db(), token)).toBeNull();
  const [request] = await joinRequests(db(), school);
  await expect(
    answerJoinRequest(db(), school, "ada", request.id, true),
  ).rejects.toThrow("closing");

  await expect(cancelClosing(db(), school, "cleo")).rejects.toThrow();
  await cancelClosing(db(), school, "ada");
  expect(await organizationByLink(db(), token)).toMatchObject({ id: school });
  await closeDueOrganizations(db(), discard, start + 30 * DAY);
  expect(await roleOf("ada")).toBe("owner");

  await quiz("shared", "ben", "workspace");
  await game("room", "ben", "finished", start + 15 * DAY);
  await game("old", "ben", "finished", 1);
  await startClosing(db(), school, "ada", "Hillside", start);
  await closeDueOrganizations(db(), discard, start + 14 * DAY - 1);
  expect(await roleOf("ben")).toBe("teacher");
  expect(discard).not.toHaveBeenCalled();

  // A room that can't be emptied keeps everything for the next hour.
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await closeDueOrganizations(
    db(),
    async () => {
      throw new Error("Unavailable");
    },
    start + 14 * DAY,
  );
  expect(log).toHaveBeenCalledOnce();
  log.mockRestore();
  expect(await roleOf("ben")).toBe("teacher");

  await closeDueOrganizations(db(), discard, start + 14 * DAY);
  expect(discard.mock.calls).toEqual([["room", "room"]]);
  expect(await where("shared")).toEqual({
    owner: "ben",
    workspace: "home-ben",
    visibility: "private",
  });
  expect(
    await first(
      "SELECT (SELECT COUNT(*) FROM organization WHERE id = ?1) + (SELECT COUNT(*) FROM member WHERE organization_id = ?1) + (SELECT COUNT(*) FROM live_session WHERE workspace_id = ?1) + (SELECT COUNT(*) FROM workspace_audit WHERE workspace_id = ?1) + (SELECT COUNT(*) FROM workspace_closing) AS n",
      school,
    ),
  ).toEqual({ n: 0 });
  // Everyone still has their own classroom.
  expect(await first("SELECT COUNT(*) AS n FROM hosted_tenant")).toEqual({
    n: 4,
  });
});

test("a school with many recent games closes over several runs", async () => {
  const now = Date.now();
  await startClosing(db(), school, "ada", "Hillside", now - 15 * DAY);
  for (let i = 0; i < 45; i++)
    await game(`g${i}`, "ben", "finished", now + DAY);
  const discard = vi.fn(async () => {});
  await closeDueOrganizations(db(), discard, now);
  expect(discard).toHaveBeenCalledTimes(40);
  expect(await roleOf("ada")).toBe("owner");
  await closeDueOrganizations(db(), discard, now);
  expect(discard).toHaveBeenCalledTimes(45);
  expect(await roleOf("ada")).toBeNull();
});
