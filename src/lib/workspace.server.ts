import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { hostedTenant, member } from "@/db/schema";
import { database, getTeacherSession } from "./auth.server";
import { hostedMode, workspaceMode } from "./auth-policy";
import { audit } from "./organizations.server";
import { isWorkspaceRole } from "./workspace-policy";

async function membershipOf(userId: string, workspaceId: string) {
  const row = await database()
    .select({ id: member.organizationId, role: member.role })
    .from(member)
    .where(
      and(eq(member.organizationId, workspaceId), eq(member.userId, userId)),
    )
    .get();
  return row && isWorkspaceRole(row.role)
    ? { id: row.id, role: row.role }
    : null;
}
/** Losing a school returns a hosted teacher to their own classroom. */
async function openMembership(userId: string, activeId?: string | null) {
  const active = activeId ? await membershipOf(userId, activeId) : null;
  if (active || !hostedMode(env)) return active;
  const own = await database()
    .select({ id: hostedTenant.organizationId })
    .from(hostedTenant)
    .where(eq(hostedTenant.userId, userId))
    .get();
  return own ? membershipOf(userId, own.id) : null;
}
export async function workspaceScope(headers: Headers) {
  const session = await getTeacherSession(headers);
  if (!session) throw new Error("Sign in to continue.");
  if (!workspaceMode(env))
    return {
      user: session.user,
      school: false as const,
      workspaceId: null,
      role: null,
    };
  const membership = await openMembership(
    session.user.id,
    session.session.activeOrganizationId,
  );
  return {
    user: session.user,
    school: true as const,
    workspaceId: membership?.id ?? null,
    role: membership?.role ?? null,
  };
}
export async function requireWorkspace(headers: Headers) {
  const scope = await workspaceScope(headers);
  if (scope.school && (!scope.workspaceId || !scope.role))
    throw new Error("Choose a workspace you belong to before continuing.");
  return scope;
}
export async function recordWorkspaceAction(
  workspaceId: string,
  actorId: string,
  action: string,
  subjectId?: string,
) {
  await audit(
    env.DB,
    workspaceId,
    actorId,
    action,
    subjectId ?? null,
    Date.now(),
  ).run();
}
