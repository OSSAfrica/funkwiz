/// <reference types="@cloudflare/vitest-plugin/types" />
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import {
  answerJoinRequest,
  askToJoin,
  chooseDomain,
  createJoinLink,
  createOrganization,
  domainOf,
  invitationsLeft,
  joinRequests,
  keepOut,
  lastWorkspace,
  organizationByEmail,
  organizationByLink,
  rememberWorkspace,
  removeJoinLink,
  setApproveJoins,
  settleJoinRequest,
  standing,
  verifyDomain,
} from "../src/lib/organizations.server";

const db = () => env.DB;
const run = (sql: string, ...args: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...args)
    .run();
let records: string[] = [];

async function person(id: string, domain = "example.test") {
  await run(
    "INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES (?, ?, ?, 1, 0, 0)",
    id,
    id,
    `${id}@${domain}`,
  );
  await run(
    "INSERT INTO organization (id, name, slug, created_at) VALUES (?, 'Home', ?, 0)",
    `home-${id}`,
    `home-${id}`,
  );
  await run(
    "INSERT INTO hosted_tenant (user_id, organization_id, plan, created_at) VALUES (?, ?, 'free', 0)",
    id,
    `home-${id}`,
  );
  await run(
    "INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (?, ?, ?, 'owner', 0)",
    `m-${id}`,
    `home-${id}`,
    id,
  );
}
const school = (name = "Hillside School", owner = "ada") =>
  createOrganization(db(), owner, { name, kind: "school" });
const roleOf = async (workspace: string, user: string) =>
  (
    await env.DB.prepare(
      "SELECT role FROM member WHERE organization_id = ? AND user_id = ?",
    )
      .bind(workspace, user)
      .first<{ role: string }>()
  )?.role;
const actions = async (workspace: string) =>
  (
    await env.DB.prepare(
      "SELECT action FROM workspace_audit WHERE workspace_id = ? ORDER BY rowid",
    )
      .bind(workspace)
      .all<{ action: string }>()
  ).results.map((row) => row.action);

beforeAll(() => applyD1Migrations(env.DB, env.TEST_MIGRATIONS));
beforeEach(async () => {
  records = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== "https://cloudflare-dns.com")
      throw new Error(`Unexpected outbound request: ${url}`);
    return Response.json({
      Answer: records.map((data) => ({ type: 16, data })),
    });
  });
  for (const table of ["user", "organization"])
    await run(`DELETE FROM ${table}`);
  await person("ada");
  await person("ben");
});
afterEach(() => vi.restoreAllMocks());

test("a teacher creates a school they own, up to the limit", async () => {
  const { id } = await school();
  expect(await roleOf(id, "ada")).toBe("owner");
  expect(await actions(id)).toEqual(["organization.created"]);
  await school("Second school");
  await expect(school("Third school")).rejects.toThrow("up to 2");
  await expect(school("evil.test", "ben")).rejects.toThrow("without a web");
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM organization WHERE id NOT LIKE 'home-%'",
    ).first("n"),
  ).toBe(2);
});

test("simultaneous requests cannot pass the limit", async () => {
  const made = await Promise.allSettled(
    Array.from({ length: 5 }, (_, n) => school(`School ${n}`)),
  );
  expect(made.filter((item) => item.status === "fulfilled")).toHaveLength(2);
});

test("a join link asks an Admin first, and a decline is final", async () => {
  const { id } = await school();
  const { token } = await createJoinLink(db(), id, "ada");
  const found = (await organizationByLink(db(), token))!;
  expect(found).toMatchObject({ id, kind: "school", verifiedDomain: null });
  expect(await askToJoin(db(), "ben", found, "link")).toBe("pending");
  expect(await askToJoin(db(), "ben", found, "link")).toBe("pending");
  expect(await roleOf(id, "ben")).toBeUndefined();

  const [request] = await joinRequests(db(), id);
  expect(request).toMatchObject({ userId: "ben", via: "link" });
  await answerJoinRequest(db(), id, "ada", request.id, false);
  expect(await askToJoin(db(), "ben", found, "link")).toBe("declined");
  await expect(
    answerJoinRequest(db(), id, "ada", request.id, true),
  ).rejects.toThrow("already answered");
  expect(await roleOf(id, "ben")).toBeUndefined();
  // Only an accepted invitation clears it.
  await settleJoinRequest(db(), id, "ben");
  expect(await standing(db(), id, "ben")).toBe("none");
});

test("approval adds a Teacher, and only from the right school", async () => {
  const { id } = await school();
  const other = await school("Other school", "ben");
  await person("cy");
  const { token } = await createJoinLink(db(), id, "ada");
  await askToJoin(db(), "cy", (await organizationByLink(db(), token))!, "link");
  const [request] = await joinRequests(db(), id);
  await expect(
    answerJoinRequest(db(), other.id, "ben", request.id, true),
  ).rejects.toThrow();
  await answerJoinRequest(db(), id, "ada", request.id, true);
  expect(await roleOf(id, "cy")).toBe("teacher");
  expect(await joinRequests(db(), id)).toEqual([]);
  expect(await actions(id)).toContain("join-request.approved");
});

test("without approval people join at once, but not after removal", async () => {
  const { id } = await school();
  await setApproveJoins(db(), id, "ada", false);
  const { token } = await createJoinLink(db(), id, "ada");
  const found = (await organizationByLink(db(), token))!;
  expect(await askToJoin(db(), "ben", found, "link")).toBe("member");
  expect(await roleOf(id, "ben")).toBe("teacher");
  await run(
    "DELETE FROM member WHERE organization_id = ? AND user_id = 'ben'",
    id,
  );
  await keepOut(db(), id, "ben");
  expect(await askToJoin(db(), "ben", found, "link")).toBe("declined");
  expect(await roleOf(id, "ben")).toBeUndefined();
});

test("a full school admits nobody else", async () => {
  const { id } = await school();
  await env.DB.batch(
    Array.from({ length: 99 }, (_, n) => [
      env.DB.prepare(
        "INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES (?1, ?1, ?1, 1, 0, 0)",
      ).bind(`u${n}`),
      env.DB.prepare(
        "INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (?1, ?2, ?1, 'teacher', 0)",
      ).bind(`u${n}`, id),
    ]).flat(),
  );
  const { token } = await createJoinLink(db(), id, "ada");
  const found = (await organizationByLink(db(), token))!;
  await askToJoin(db(), "ben", found, "link");
  const [request] = await joinRequests(db(), id);
  await expect(
    answerJoinRequest(db(), id, "ada", request.id, true),
  ).rejects.toThrow("100 members");
  // The request waits for a free place.
  expect(await joinRequests(db(), id)).toHaveLength(1);
});

test("old, replaced and switched-off links stop working", async () => {
  const { id } = await school();
  const first = await createJoinLink(db(), id, "ada");
  const second = await createJoinLink(db(), id, "ada");
  expect(await organizationByLink(db(), first.token)).toBeNull();
  expect(await organizationByLink(db(), second.token)).toMatchObject({ id });
  expect(
    await organizationByLink(db(), second.token, second.expiresAt),
  ).toBeNull();
  await removeJoinLink(db(), id, "ada");
  expect(await organizationByLink(db(), second.token)).toBeNull();
  await expect(createJoinLink(db(), "home-ada", "ada")).rejects.toThrow(
    "Only a school",
  );
});

test("a domain counts only after DNS proves it, for one school", async () => {
  const { id } = await school();
  const rival = await school("Rival school", "ben");
  await person("cy", "hillside.example");
  await expect(chooseDomain(db(), id, "gmail.com")).rejects.toThrow(
    "gmail.com",
  );
  await chooseDomain(db(), id, "Hillside.example");
  await chooseDomain(db(), rival.id, "hillside.example");
  const { proof } = (await domainOf(db(), id))!;
  await chooseDomain(db(), id, "hillside.example");
  expect((await domainOf(db(), id))!.proof).toBe(proof);

  await expect(verifyDomain(db(), id, "ada")).rejects.toThrow("couldn’t find");
  expect(await organizationByEmail(db(), "cy@hillside.example")).toBeNull();

  const rivalProof = (await domainOf(db(), rival.id))!.proof;
  records = [
    '"v=spf1 ~all"',
    `"${proof.slice(0, 20)}" "${proof.slice(20)}"`,
    `"${rivalProof}"`,
  ];
  await verifyDomain(db(), id, "ada");
  const found = (await organizationByEmail(db(), "cy@hillside.example"))!;
  expect(found).toMatchObject({ id, verifiedDomain: "hillside.example" });
  expect(await organizationByEmail(db(), "x@sub.hillside.example")).toBeNull();
  expect(await askToJoin(db(), "cy", found, "domain")).toBe("pending");
  await expect(verifyDomain(db(), rival.id, "ben")).rejects.toThrow(
    "already uses",
  );
  // A different domain starts again, unproven.
  await chooseDomain(db(), id, "other.example");
  expect((await domainOf(db(), id))!.verifiedAt).toBeNull();
});

test("signing in returns to the last workspace while still a member", async () => {
  const { id } = await school();
  await rememberWorkspace(db(), "ben", id);
  expect(await lastWorkspace(db(), "ben")).toBeNull();
  await rememberWorkspace(db(), "ada", id);
  expect(await lastWorkspace(db(), "ada")).toBe(id);
  await run("DELETE FROM member WHERE organization_id = ?", id);
  expect(await lastWorkspace(db(), "ada")).toBeNull();
  // Deleting the school must not be blocked by, or delete, the account row.
  await run("DELETE FROM organization WHERE id = ?", id);
  expect(
    await env.DB.prepare(
      "SELECT last_organization_id AS last FROM hosted_tenant WHERE user_id = 'ada'",
    ).first(),
  ).toEqual({ last: null });
});

test("invitations are limited by person and by workspace each day", async () => {
  const { id } = await school();
  const now = Date.now();
  const add = (n: number, workspace: string, by: string, at: number) =>
    env.DB.batch(
      Array.from({ length: n }, () =>
        env.DB.prepare(
          "INSERT INTO invitation (id, organization_id, email, role, status, expires_at, created_at, inviter_id) VALUES (?, ?, 'x@example.test', 'teacher', 'canceled', 0, ?, ?)",
        ).bind(crypto.randomUUID(), workspace, at, by),
      ),
    );
  await add(40, id, "ada", now - 25 * 60 * 60 * 1000);
  expect(await invitationsLeft(db(), id, "ada", now)).toBe(50);
  await add(30, id, "ada", now - 1000);
  await add(20, "home-ada", "ada", now - 1000);
  // Cancelling or changing workspace gives no more.
  expect(await invitationsLeft(db(), id, "ada", now)).toBe(0);
  expect(await invitationsLeft(db(), id, "ben", now)).toBe(20);
});
