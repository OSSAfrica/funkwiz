import { createServerFn } from "@tanstack/react-start";
import {
  getRequestHeaders,
  setResponseHeader,
} from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { createAuth, getTeacherSession, requireTeacher } from "./auth.server";
import { hostedMode } from "./auth-policy";
import { organizationKinds } from "./organization-policy";
import {
  answerJoinRequest,
  askToJoin,
  chooseDomain,
  createJoinLink,
  createOrganization,
  organizationByEmail,
  organizationByLink,
  removeDomain,
  removeJoinLink,
  rememberWorkspace,
  setApproveJoins,
  standing,
  verifyDomain,
} from "./organizations.server";
import { requireWorkspace } from "./workspace.server";
import { canManageMembers } from "./workspace-policy";

async function hostedTeacher() {
  if (!hostedMode(env))
    throw new Error("Creating and joining schools is part of hosted Funkwiz.");
  return requireTeacher(getRequestHeaders());
}
async function organizationManager() {
  await hostedTeacher();
  const scope = await requireWorkspace(getRequestHeaders());
  if (!scope.workspaceId || !canManageMembers(scope.role))
    throw new Error("Workspace administrator access is required.");
  return { workspaceId: scope.workspaceId, userId: scope.user.id };
}
async function openWorkspace(userId: string, organizationId: string) {
  await createAuth().api.setActiveOrganization({
    headers: getRequestHeaders(),
    body: { organizationId },
  });
  await rememberWorkspace(env.DB, userId, organizationId);
}

export const registerOrganization = createServerFn({ method: "POST" })
  .validator((value: unknown) =>
    z
      .object({
        name: z.string().trim().min(1).max(100),
        kind: z.enum(organizationKinds),
      })
      .parse(value),
  )
  .handler(async ({ data }) => {
    const teacher = await hostedTeacher();
    const created = await createOrganization(env.DB, teacher.id, data);
    await openWorkspace(teacher.id, created.id);
    return created;
  });

const linkToken = (value: unknown) => z.string().max(100).parse(value);
export const getJoinLink = createServerFn({ method: "GET" })
  .validator(linkToken)
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "no-store");
    setResponseHeader("Referrer-Policy", "no-referrer");
    const found = hostedMode(env)
      ? await organizationByLink(env.DB, data)
      : null;
    if (!found) return null;
    const session = await getTeacherSession(getRequestHeaders());
    return {
      name: found.name,
      kind: found.kind,
      verifiedDomain: found.verifiedDomain,
      approval: Boolean(found.approveJoins),
      standing: session
        ? await standing(env.DB, found.id, session.user.id)
        : ("none" as const),
    };
  });
export const joinByLink = createServerFn({ method: "POST" })
  .validator(linkToken)
  .handler(async ({ data }) => {
    const teacher = await hostedTeacher();
    const found = await organizationByLink(env.DB, data);
    if (!found) throw new Error("This join link has ended. Ask for a new one.");
    const result = await askToJoin(env.DB, teacher.id, found, "link");
    if (result === "member") await openWorkspace(teacher.id, found.id);
    return { standing: result };
  });
/** The school comes from the confirmed address, never from the browser. */
export const joinByEmail = createServerFn({ method: "POST" }).handler(
  async () => {
    const teacher = await hostedTeacher();
    const found = await organizationByEmail(env.DB, teacher.email);
    if (!found) throw new Error("No school uses your email domain yet.");
    const result = await askToJoin(env.DB, teacher.id, found, "domain");
    if (result === "member") await openWorkspace(teacher.id, found.id);
    return { standing: result };
  },
);

export const answerJoin = createServerFn({ method: "POST" })
  .validator((value: unknown) =>
    z
      .object({ id: z.string().min(1).max(100), approve: z.boolean() })
      .parse(value),
  )
  .handler(async ({ data }) => {
    const { workspaceId, userId } = await organizationManager();
    await answerJoinRequest(env.DB, workspaceId, userId, data.id, data.approve);
    return { success: true };
  });
export const startJoinLink = createServerFn({ method: "POST" }).handler(
  async () => {
    const { workspaceId, userId } = await organizationManager();
    const { token } = await createJoinLink(env.DB, workspaceId, userId);
    const url = new URL("/join-team", env.BETTER_AUTH_URL);
    url.searchParams.set("token", token);
    return { url: url.href };
  },
);
export const changeJoining = createServerFn({ method: "POST" })
  .validator((value: unknown) =>
    z
      .discriminatedUnion("action", [
        z.object({ action: z.literal("end-link") }),
        z.object({ action: z.literal("approval"), on: z.boolean() }),
        z.object({ action: z.literal("domain"), domain: z.string().max(260) }),
        z.object({ action: z.literal("check-domain") }),
        z.object({ action: z.literal("remove-domain") }),
      ])
      .parse(value),
  )
  .handler(async ({ data }) => {
    const { workspaceId, userId } = await organizationManager();
    if (data.action === "end-link")
      await removeJoinLink(env.DB, workspaceId, userId);
    else if (data.action === "approval")
      await setApproveJoins(env.DB, workspaceId, userId, data.on);
    else if (data.action === "domain")
      await chooseDomain(env.DB, workspaceId, data.domain);
    else if (data.action === "check-domain")
      await verifyDomain(env.DB, workspaceId, userId);
    else await removeDomain(env.DB, workspaceId, userId);
    return { success: true };
  });
