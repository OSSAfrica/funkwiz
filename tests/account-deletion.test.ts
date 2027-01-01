/// <reference types="@cloudflare/vitest-plugin/types" />
import { beforeAll, beforeEach, expect, test } from "vitest";
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import {
  deleteTeacher,
  deletionBlock,
} from "../src/lib/account-deletion.server";

const now = Date.parse("2027-01-01T12:00:00Z");
const ids = async (sql: string) =>
  (await env.DB.prepare(sql).all<{ id: string }>()).results.map(
    (row) => row.id,
  );
const member = (workspace: string, user: string, role: string, joined = 0) =>
  env.DB.prepare(
    "INSERT INTO member(id,organization_id,user_id,role,created_at) VALUES(?,?,?,?,?)",
  ).bind(`${workspace}-${user}`, workspace, user, role, joined);
const quiz = (
  id: string,
  owner: string,
  workspace: string,
  visibility: string,
) =>
  env.DB.prepare(
    "INSERT INTO quiz(id,owner_id,workspace_id,visibility,title,description,cover,questions,created_at,updated_at) VALUES(?,?,?,?,'Quiz','','space','[]',0,0)",
  ).bind(id, owner, workspace, visibility);
const game = (
  id: string,
  owner: string,
  workspace: string,
  status: string,
  expires = now + 1000,
) =>
  env.DB.prepare(
    "INSERT INTO live_session(id,owner_id,workspace_id,code,title,status,created_at,expires_at,report) VALUES(?,?,?,'123456',?,?,0,?,?)",
  ).bind(
    id,
    owner,
    workspace,
    id,
    status,
    expires,
    status === "finished" ? "{}" : null,
  );

beforeAll(() => applyD1Migrations(env.DB, env.TEST_MIGRATIONS));
beforeEach(async () => {
  await env.DB.batch([
    ...["quiz", "live_session", "organization", "user", "verification"].map(
      (table) => env.DB.prepare(`DELETE FROM ${table}`),
    ),
    ...["ada", "ben", "cy"].map((id) =>
      env.DB.prepare(
        "INSERT INTO user(id,name,email,email_verified,created_at,updated_at) VALUES(?,?,?,1,0,0)",
      ).bind(id, id, `${id}@example.test`),
    ),
    ...["home", "school"].map((id) =>
      env.DB.prepare(
        "INSERT INTO organization(id,name,slug,created_at) VALUES(?,?,?,0)",
      ).bind(id, id, id),
    ),
    env.DB.prepare(
      "INSERT INTO hosted_tenant(user_id,organization_id,plan,created_at) VALUES('ada','home','free',0)",
    ),
    member("home", "ada", "owner"),
    member("school", "ada", "teacher"),
    member("school", "cy", "owner", 2),
    member("school", "ben", "owner", 1),
    quiz("home-quiz", "ada", "home", "workspace"),
    quiz("shared", "ada", "school", "workspace"),
    quiz("draft", "ada", "school", "private"),
    quiz("ben-quiz", "ben", "school", "private"),
    game("home-game", "ada", "home", "finished"),
    game("report", "ada", "school", "finished"),
    game("unfinished", "ada", "school", "lobby", now - 1),
    env.DB.prepare(
      "INSERT INTO workspace_audit(id,workspace_id,actor_id,action,created_at) VALUES('log','school','ada','quiz.shared',0)",
    ),
    env.DB.prepare(
      "INSERT INTO session(id,token,user_id,expires_at,created_at,updated_at) VALUES('s','t','ada',?,0,0)",
    ).bind(now),
    env.DB.prepare(
      "INSERT INTO verification(id,identifier,value,expires_at,created_at,updated_at) VALUES('v','reset-password:x','ada',0,0,0)",
    ),
  ]);
});

test("deletes the teacher's own data and hands shared work to the workspace", async () => {
  expect(await deletionBlock(env.DB, "ada", now)).toBeNull();
  await deleteTeacher(env.DB, "ada", now);
  expect(await ids("SELECT id FROM user ORDER BY id")).toEqual(["ben", "cy"]);
  expect(await ids("SELECT id FROM organization")).toEqual(["school"]);
  expect(
    await ids("SELECT id || ':' || owner_id AS id FROM quiz ORDER BY id"),
  ).toEqual(["ben-quiz:ben", "shared:ben"]);
  expect(
    await ids("SELECT id || ':' || owner_id AS id FROM live_session"),
  ).toEqual(["report:ben"]);
  expect(
    await ids("SELECT id FROM workspace_audit WHERE actor_id IS NULL"),
  ).toEqual(["log"]);
  for (const table of ["session", "verification"])
    expect(await ids(`SELECT id FROM ${table}`), table).toEqual([]);
});

test("an open game or a workspace left without an owner changes nothing", async () => {
  const before = await ids(
    "SELECT id FROM quiz UNION SELECT id FROM live_session ORDER BY id",
  );
  await game("open", "ada", "school", "active").run();
  expect(await deletionBlock(env.DB, "ada", now)).toEqual({
    reason: "open-game",
    title: "open",
  });
  // The transaction refuses on its own, even if the earlier check was skipped.
  await expect(deleteTeacher(env.DB, "ada", now)).rejects.toThrow();
  await env.DB.prepare("DELETE FROM live_session WHERE id='open'").run();

  await member("home", "ben", "admin").run();
  expect(await deletionBlock(env.DB, "ada", now)).toEqual({
    reason: "only-owner",
    title: "home",
  });
  await expect(deleteTeacher(env.DB, "ada", now)).rejects.toThrow();
  expect(
    await ids(
      "SELECT id FROM quiz UNION SELECT id FROM live_session ORDER BY id",
    ),
  ).toEqual(before);
  expect(await ids("SELECT id FROM user")).toContain("ada");

  await env.DB.prepare(
    "UPDATE member SET role='owner' WHERE id='home-ben'",
  ).run();
  await deleteTeacher(env.DB, "ada", now);
  // The tenant record goes with the teacher; the workspace others use stays.
  expect(await ids("SELECT id FROM organization ORDER BY id")).toEqual([
    "home",
    "school",
  ]);
});

test("AI draft counts go with the account and its own workspaces", async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM quiz_ai_usage"),
    ...[
      ["user", "ada"],
      ["own-key", "ada"],
      ["own-key", "ben"],
      ["workspace", "home"],
      ["workspace", "school"],
    ].map(([type, id]) =>
      env.DB.prepare(
        "INSERT INTO quiz_ai_usage(scope_type,scope_id,day_key,generation_count,updated_at) VALUES(?,?,'2027-01-01',1,0)",
      ).bind(type, id),
    ),
  ]);
  await deleteTeacher(env.DB, "ada", now);
  expect(
    await ids(
      "SELECT scope_type || ':' || scope_id AS id FROM quiz_ai_usage ORDER BY id",
    ),
  ).toEqual(["own-key:ben", "workspace:school"]);
});
