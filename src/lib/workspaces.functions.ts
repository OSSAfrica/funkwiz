import { createServerFn } from "@tanstack/react-start";
import {
  getRequestHeaders,
  setResponseHeader,
} from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { and, desc, eq, isNotNull, isNull, or, gt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import {
  hostedTenant,
  invitation,
  member,
  organization,
  organizationProfile,
  quiz,
  liveSession,
  user,
  workspaceAudit,
  workspaceClosing,
  workspaceDomain,
  workspaceInviteProof,
  workspaceJoinLink,
} from "@/db/schema";
import { createAuth, database, requireTeacher } from "./auth.server";
import { hostedMode, isTeacher, workspaceMode } from "./auth-policy";
import { ownPhoto, parsePhoto } from "./avatar";
import { PAUSED, canManageMembers, isWorkspaceRole } from "./workspace-policy";
import {
  cancelClosing,
  changeMember,
  leaveOrganization,
  renameOrganization,
  saveLogo,
  startClosing,
  transferOwnership,
} from "./organization-control.server";
import { invitationHash } from "./school-access.server";
import {
  recordWorkspaceAction,
  requireWorkspace,
  workspaceScope,
} from "./workspace.server";
import {
  INVITATIONS_PER_DAY,
  ORGANIZATIONS_PER_PERSON,
} from "./organization-policy";
import {
  assertNotClosing,
  countJoinRequests,
  domainOf,
  invitationsLeft,
  joinRequests,
  organizationByEmail,
  organizationsCreated,
  rememberWorkspace,
  settleJoinRequest,
  standing,
} from "./organizations.server";
import { sendWorkspaceInvitation } from "./auth-email.server";
import { emailConfigured } from "./email-provider";
import { selectedEmailProvider } from "./email-settings.server";

const affected = alias(user, "affected");

async function workspaceTeacher() {
  if (!workspaceMode(env)) throw new Error("Workspace mode is not enabled.");
  return requireTeacher(getRequestHeaders());
}
async function manager() {
  await workspaceTeacher();
  const scope = await requireWorkspace(getRequestHeaders());
  if (!scope.workspaceId || !canManageMembers(scope.role))
    throw new Error("Workspace administrator access is required.");
  return { ...scope, workspaceId: scope.workspaceId };
}
export const getWorkspaceState = createServerFn({ method: "GET" }).handler(
  async () => {
    const teacher = await requireTeacher(getRequestHeaders());
    if (!workspaceMode(env))
      return {
        school: false,
        hosted: false,
        suggested: null,
        joinRequests: 0,
        paused: [],
        memberships: [],
        active: null,
        canCreate: false,
        legacyQuizzes: 0,
        legacyReports: 0,
        activeLegacyGames: [],
      };
    const db = database();
    const everywhere = await db
      .select({
        id: organization.id,
        name: organization.name,
        role: member.role,
        kind: organizationProfile.kind,
        domain: workspaceDomain.domain,
        closesAt: workspaceClosing.closesAt,
        own: hostedTenant.userId,
      })
      .from(member)
      .innerJoin(organization, eq(member.organizationId, organization.id))
      .leftJoin(
        organizationProfile,
        eq(organizationProfile.organizationId, organization.id),
      )
      // Only a proven domain counts, so an unproven one is never shown.
      .leftJoin(
        workspaceDomain,
        and(
          eq(workspaceDomain.organizationId, organization.id),
          isNotNull(workspaceDomain.verifiedAt),
        ),
      )
      .leftJoin(
        workspaceClosing,
        eq(workspaceClosing.organizationId, organization.id),
      )
      .leftJoin(
        hostedTenant,
        and(
          eq(hostedTenant.organizationId, organization.id),
          eq(hostedTenant.userId, teacher.id),
        ),
      )
      .where(eq(member.userId, teacher.id));
    const memberships = everywhere
      .filter(({ role }) => isWorkspaceRole(role))
      .map(({ own, ...item }) => ({ ...item, own: Boolean(own) }));
    const { workspaceId } = await workspaceScope(getRequestHeaders());
    const open = memberships.find((item) => item.id === workspaceId);
    const pictures = open
      ? await db
          .select({ logo: organization.logo })
          .from(organization)
          .where(eq(organization.id, open.id))
          .get()
      : null;
    const active = open ? { ...open, logo: ownPhoto(pictures?.logo) } : null;
    const [legacyQuizzes, legacyReports] = await Promise.all([
      db
        .select({ id: quiz.id })
        .from(quiz)
        .where(and(eq(quiz.ownerId, teacher.id), isNull(quiz.workspaceId))),
      db
        .select({
          id: liveSession.id,
          code: liveSession.code,
          title: liveSession.title,
          status: liveSession.status,
          expiresAt: liveSession.expiresAt,
        })
        .from(liveSession)
        .where(
          and(
            eq(liveSession.ownerId, teacher.id),
            isNull(liveSession.workspaceId),
          ),
        ),
    ]);
    const hosted = hostedMode(env);
    const match = hosted
      ? await organizationByEmail(env.DB, teacher.email)
      : null;
    const matchStanding = match
      ? await standing(env.DB, match.id, teacher.id)
      : "member";
    return {
      school: true,
      hosted,
      // Their school is already here, going by their confirmed email address.
      suggested:
        match && (matchStanding === "none" || matchStanding === "pending")
          ? { id: match.id, name: match.name, standing: matchStanding }
          : null,
      joinRequests:
        hosted && active && canManageMembers(active.role)
          ? await countJoinRequests(env.DB, active.id)
          : 0,
      memberships,
      // Named, so someone whose access is paused knows why a school is missing.
      paused: everywhere
        .filter(({ role }) => role === PAUSED)
        .map(({ id, name }) => ({ id, name })),
      active,
      canCreate: hosted
        ? (await organizationsCreated(env.DB, teacher.id)) <
          ORGANIZATIONS_PER_PERSON
        : isTeacher(teacher.email, env) ||
          memberships.some((item) => item.role === "owner"),
      legacyQuizzes: legacyQuizzes.length,
      legacyReports: legacyReports.length,
      activeLegacyGames: legacyReports
        .filter(
          (game) =>
            (game.status === "lobby" || game.status === "active") &&
            game.expiresAt.getTime() > Date.now(),
        )
        .map((game) => ({ code: game.code, title: game.title })),
    };
  },
);
export type WorkspaceState = Awaited<ReturnType<typeof getWorkspaceState>>;

export const selectWorkspace = createServerFn({ method: "POST" })
  .validator((value: unknown) => z.string().min(1).max(100).parse(value))
  .handler(async ({ data }) => {
    const teacher = await workspaceTeacher();
    await createAuth().api.setActiveOrganization({
      headers: getRequestHeaders(),
      body: { organizationId: data },
    });
    await rememberWorkspace(env.DB, teacher.id, data);
    return { success: true };
  });
/** Links from AI apps open wherever the quiz was saved. */
export const openWorkspaceOfQuiz = createServerFn({ method: "POST" })
  .validator((value: unknown) => z.uuid().parse(value))
  .handler(async ({ data }) => {
    const teacher = await requireTeacher(getRequestHeaders());
    if (!workspaceMode(env)) return { opened: false };
    const row = await database()
      .select({ id: member.organizationId, role: member.role })
      .from(quiz)
      .innerJoin(
        member,
        and(
          eq(member.organizationId, quiz.workspaceId),
          eq(member.userId, teacher.id),
        ),
      )
      .where(and(eq(quiz.id, data), eq(quiz.ownerId, teacher.id)))
      .get();
    if (!row || !isWorkspaceRole(row.role)) return { opened: false };
    await createAuth().api.setActiveOrganization({
      headers: getRequestHeaders(),
      body: { organizationId: row.id },
    });
    await rememberWorkspace(env.DB, teacher.id, row.id);
    return { opened: true };
  });
export const createWorkspace = createServerFn({ method: "POST" })
  .validator((value: unknown) =>
    z.object({ name: z.string().trim().min(1).max(100) }).parse(value),
  )
  .handler(async ({ data }) => {
    const teacher = await workspaceTeacher();
    const slug = `${
      data.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 45) || "workspace"
    }-${crypto.randomUUID().slice(0, 8)}`;
    const created = await createAuth().api.createOrganization({
      headers: getRequestHeaders(),
      body: { name: data.name, slug },
    });
    if (!created) throw new Error("Workspace creation did not complete.");
    await createAuth().api.setActiveOrganization({
      headers: getRequestHeaders(),
      body: { organizationId: created.id },
    });
    await recordWorkspaceAction(created.id, teacher.id, "workspace.created");
    return { id: created.id };
  });

export const getWorkspaceManagement = createServerFn({ method: "GET" }).handler(
  async () => {
    const scope = await manager();
    const db = database();
    const [
      members,
      invitations,
      audit,
      profile,
      joinLink,
      domain,
      requests,
      invitesLeft,
    ] = await Promise.all([
      db
        .select({
          id: member.id,
          userId: member.userId,
          role: member.role,
          name: user.name,
          email: user.email,
          image: user.image,
        })
        .from(member)
        .innerJoin(user, eq(member.userId, user.id))
        .where(eq(member.organizationId, scope.workspaceId)),
      db
        .select({
          id: invitation.id,
          email: invitation.email,
          role: invitation.role,
          expiresAt: invitation.expiresAt,
        })
        .from(invitation)
        .where(
          and(
            eq(invitation.organizationId, scope.workspaceId),
            eq(invitation.status, "pending"),
          ),
        ),
      db
        .select({
          id: workspaceAudit.id,
          action: workspaceAudit.action,
          subjectId: workspaceAudit.subjectId,
          createdAt: workspaceAudit.createdAt,
          actor: user.name,
          // A person, or the address an invitation was sent to.
          subject: sql<
            string | null
          >`COALESCE(${affected.name}, ${invitation.email})`,
        })
        .from(workspaceAudit)
        .leftJoin(user, eq(workspaceAudit.actorId, user.id))
        .leftJoin(affected, eq(workspaceAudit.subjectUserId, affected.id))
        .leftJoin(
          invitation,
          and(
            eq(workspaceAudit.subjectId, invitation.id),
            eq(invitation.organizationId, scope.workspaceId),
          ),
        )
        .where(eq(workspaceAudit.workspaceId, scope.workspaceId))
        .orderBy(desc(workspaceAudit.createdAt))
        .limit(30),
      db
        .select({
          kind: organizationProfile.kind,
          approveJoins: organizationProfile.approveJoins,
        })
        .from(organizationProfile)
        .where(eq(organizationProfile.organizationId, scope.workspaceId))
        .get(),
      db
        .select({ expiresAt: workspaceJoinLink.expiresAt })
        .from(workspaceJoinLink)
        .where(
          and(
            eq(workspaceJoinLink.organizationId, scope.workspaceId),
            gt(workspaceJoinLink.expiresAt, new Date()),
          ),
        )
        .get(),
      domainOf(env.DB, scope.workspaceId),
      joinRequests(env.DB, scope.workspaceId),
      hostedMode(env)
        ? invitationsLeft(env.DB, scope.workspaceId, scope.user.id)
        : null,
    ]);
    return {
      members: members.map(({ image, ...person }) => ({
        ...person,
        photo: ownPhoto(image),
      })),
      invitations,
      invitesLeft,
      // Joining without an invitation is for schools on the hosted service.
      joining:
        profile && hostedMode(env)
          ? {
              ...profile,
              link: joinLink ?? null,
              domain: domain ?? null,
              requests,
            }
          : null,
      audit,
      emailEnabled: emailConfigured(env, await selectedEmailProvider(env)),
      actorId: scope.user.id,
      role: scope.role,
    };
  },
);

export const inviteWorkspaceTeacher = createServerFn({ method: "POST" })
  .validator((value: unknown) =>
    z
      .object({
        email: z.email().max(254),
        role: z.enum(["admin", "teacher"]),
        emailDelivery: z.boolean().default(false),
      })
      .parse(value),
  )
  .handler(async ({ data }) => {
    const scope = await manager();
    if (
      data.emailDelivery &&
      !emailConfigured(env, await selectedEmailProvider(env))
    )
      throw new Error(
        "Configure an email sender before sending invitations, or use a private invitation link.",
      );
    await assertNotClosing(env.DB, scope.workspaceId);
    const email = data.email.trim().toLowerCase();
    if (
      hostedMode(env) &&
      !(await invitationsLeft(env.DB, scope.workspaceId, scope.user.id))
    )
      throw new Error(
        `You can send ${INVITATIONS_PER_DAY} invitations a day. Try again tomorrow.`,
      );
    const invite = await createAuth().api.createInvitation({
      headers: getRequestHeaders(),
      body: { email, role: data.role, organizationId: scope.workspaceId },
    });
    const proof = randomBytes(32).toString("base64url");
    await database()
      .insert(workspaceInviteProof)
      .values({ invitationId: invite.id, tokenHash: invitationHash(proof) });
    await recordWorkspaceAction(
      scope.workspaceId,
      scope.user.id,
      "invitation.created",
      invite.id,
    );
    const url = new URL("/accept-invite", env.BETTER_AUTH_URL);
    url.searchParams.set("token", proof);
    let sent = false;
    if (data.emailDelivery) {
      const workspace = await database()
        .select()
        .from(organization)
        .where(eq(organization.id, scope.workspaceId))
        .get();
      try {
        await sendWorkspaceInvitation(
          env,
          email,
          url.href,
          workspace!.name,
          scope.user.name,
        );
        sent = true;
      } catch {
        /* The private link remains usable; report delivery status without provider details. */
      }
    }
    return {
      id: invite.id,
      url: url.href,
      sent,
      emailRequested: data.emailDelivery,
    };
  });

export const cancelWorkspaceInvitation = createServerFn({ method: "POST" })
  .validator((value: unknown) => z.string().min(1).max(100).parse(value))
  .handler(async ({ data }) => {
    const scope = await manager();
    await database()
      .update(invitation)
      .set({ status: "canceled" })
      .where(
        and(
          eq(invitation.id, data),
          eq(invitation.organizationId, scope.workspaceId),
          eq(invitation.status, "pending"),
        ),
      );
    await recordWorkspaceAction(
      scope.workspaceId,
      scope.user.id,
      "invitation.canceled",
      data,
    );
    return { success: true };
  });

export const changeWorkspaceMember = createServerFn({ method: "POST" })
  .validator((value: unknown) =>
    z
      .object({
        memberId: z.string().min(1).max(100),
        role: z.enum(["owner", "admin", "teacher"]).optional(),
        remove: z.boolean().default(false),
        pause: z.boolean().default(false),
        /** Who takes over the shared quizzes and reports of a removed person. */
        handOverTo: z.string().min(1).max(100).nullish(),
      })
      .refine(
        (value) => value.remove || value.pause || value.role,
        "Choose a role, or pause or remove the member.",
      )
      .parse(value),
  )
  .handler(async ({ data }) => {
    const scope = await manager();
    const changed = await changeMember(
      env.DB,
      scope.workspaceId,
      scope.user.id,
      data.memberId,
      data.remove
        ? { type: "remove", handOverTo: data.handOverTo ?? null }
        : data.pause
          ? { type: "pause" }
          : { type: "role", role: data.role! },
    );
    if (changed.lostAccess)
      await endHostAccess(scope.workspaceId, changed.userId);
    return { success: true };
  });

/** Closes the host screens of games this person still has open here. */
async function endHostAccess(workspaceId: string, userId: string) {
  const games = await database()
    .select({ code: liveSession.code })
    .from(liveSession)
    .where(
      and(
        eq(liveSession.workspaceId, workspaceId),
        eq(liveSession.ownerId, userId),
        or(eq(liveSession.status, "lobby"), eq(liveSession.status, "active")),
        gt(liveSession.expiresAt, new Date()),
      ),
    )
    .limit(10);
  await Promise.allSettled(
    games.map((game) =>
      env.LIVE_ROOMS.getByName(game.code).refreshHostAccess(),
    ),
  );
}

const workspaceChange = z.discriminatedUnion("type", [
  z.object({ type: z.literal("rename"), name: z.string().max(200) }),
  z.object({
    type: z.literal("logo"),
    logo: z.string().max(60_000).nullable(),
  }),
  z.object({
    type: z.literal("transfer"),
    memberId: z.string().min(1).max(100),
  }),
  z.object({ type: z.literal("leave") }),
  z.object({ type: z.literal("close"), name: z.string().max(200) }),
  z.object({ type: z.literal("keep-open") }),
]);
export type WorkspaceChange = z.infer<typeof workspaceChange>;

/**
 * Changes to the workspace itself. The page names the workspace it shows, so
 * another tab that opened a different one can't redirect the change.
 */
export const changeWorkspace = createServerFn({ method: "POST" })
  .validator((value: unknown) =>
    z
      .object({
        workspaceId: z.string().min(1).max(100),
        change: workspaceChange,
      })
      .parse(value),
  )
  .handler(async ({ data: { workspaceId, change } }) => {
    await workspaceTeacher();
    const scope = await requireWorkspace(getRequestHeaders());
    if (scope.workspaceId !== workspaceId)
      throw new Error(
        "You have another workspace open now. Refresh this page and try again.",
      );
    const at = [env.DB, workspaceId, scope.user.id] as const;
    if (change.type === "rename") await renameOrganization(...at, change.name);
    else if (change.type === "logo")
      await saveLogo(...at, parsePhoto(change.logo));
    else if (change.type === "transfer")
      await transferOwnership(...at, change.memberId);
    else if (change.type === "leave") await leaveOrganization(...at);
    else if (change.type === "close") {
      if (!hostedMode(env))
        throw new Error("Closing is for schools on hosted Funkwiz.");
      await startClosing(...at, change.name);
    } else await cancelClosing(...at);
    return { success: true };
  });

export const movePersonalLibrary = createServerFn({ method: "POST" })
  .validator((value: unknown) =>
    z.object({ confirmed: z.literal(true) }).parse(value),
  )
  .handler(async () => {
    const scope = await manager();
    if (scope.role !== "owner" || !isTeacher(scope.user.email, env))
      throw new Error(
        "Only the installation owner can move the existing Personal library.",
      );
    const active = await env.DB.prepare(
      "SELECT id FROM live_session WHERE owner_id = ? AND workspace_id IS NULL AND status IN ('lobby','active') AND expires_at > ? LIMIT 1",
    )
      .bind(scope.user.id, Date.now())
      .first();
    if (active)
      throw new Error(
        "Finish or close active Personal games before moving your library.",
      );
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE quiz SET workspace_id = ? WHERE owner_id = ? AND workspace_id IS NULL",
      ).bind(scope.workspaceId, scope.user.id),
      env.DB.prepare(
        "UPDATE live_session SET workspace_id = ? WHERE owner_id = ? AND workspace_id IS NULL",
      ).bind(scope.workspaceId, scope.user.id),
      env.DB.prepare(
        "INSERT INTO workspace_audit(id,workspace_id,actor_id,action,created_at) VALUES(?,?,?,'library.migrated',?)",
      ).bind(crypto.randomUUID(), scope.workspaceId, scope.user.id, Date.now()),
    ]);
    return { success: true };
  });

export const getWorkspaceInvitation = createServerFn({ method: "GET" })
  .validator((value: unknown) => z.string().max(100).parse(value))
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "no-store");
    setResponseHeader("Referrer-Policy", "no-referrer");
    if (!workspaceMode(env) || !/^[A-Za-z0-9_-]{43}$/.test(data)) return null;
    const row = await database()
      .select({
        id: invitation.id,
        email: invitation.email,
        role: invitation.role,
        workspace: organization.name,
        expiresAt: invitation.expiresAt,
      })
      .from(workspaceInviteProof)
      .innerJoin(
        invitation,
        eq(workspaceInviteProof.invitationId, invitation.id),
      )
      .innerJoin(organization, eq(invitation.organizationId, organization.id))
      .where(
        and(
          eq(workspaceInviteProof.tokenHash, invitationHash(data)),
          eq(invitation.status, "pending"),
        ),
      )
      .get();
    if (
      !row ||
      row.expiresAt.getTime() <= Date.now() ||
      !isWorkspaceRole(row.role)
    )
      return null;
    const registered = await database()
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, row.email))
      .get();
    return {
      email: row.email,
      role: row.role,
      workspace: row.workspace,
      // The link holder may not own the address, so a public service must not
      // reveal whether it has an account.
      registered: !hostedMode(env) && Boolean(registered),
    };
  });
export const acceptWorkspaceInvitation = createServerFn({ method: "POST" })
  .validator((value: unknown) => z.string().max(100).parse(value))
  .handler(async ({ data }) => {
    const teacher = await workspaceTeacher();
    const proof = await database()
      .select({
        id: invitation.id,
        workspaceId: invitation.organizationId,
        email: invitation.email,
      })
      .from(workspaceInviteProof)
      .innerJoin(
        invitation,
        eq(workspaceInviteProof.invitationId, invitation.id),
      )
      .where(eq(workspaceInviteProof.tokenHash, invitationHash(data)))
      .get();
    if (!proof || proof.email !== teacher.email)
      throw new Error("Sign in using the invited email address.");
    await assertNotClosing(env.DB, proof.workspaceId);
    await createAuth().api.acceptInvitation({
      headers: getRequestHeaders(),
      body: { invitationId: proof.id },
    });
    await database()
      .delete(workspaceInviteProof)
      .where(eq(workspaceInviteProof.invitationId, proof.id));
    await createAuth().api.setActiveOrganization({
      headers: getRequestHeaders(),
      body: { organizationId: proof.workspaceId },
    });
    await settleJoinRequest(env.DB, proof.workspaceId, teacher.id);
    await rememberWorkspace(env.DB, teacher.id, proof.workspaceId);
    await recordWorkspaceAction(
      proof.workspaceId,
      teacher.id,
      "invitation.accepted",
      proof.id,
    );
    return { success: true };
  });
