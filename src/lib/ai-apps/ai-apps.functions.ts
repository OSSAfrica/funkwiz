import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { z } from "zod";
import { env } from "cloudflare:workers";
import { aiAppsEnabled, authConfigured } from "../auth-policy";
import { database, getTeacherSession, requireTeacher } from "../auth.server";
import { and, eq } from "drizzle-orm";
import { hostedTenant, member, organization } from "@/db/schema";
import { workspaceMode } from "../auth-policy";
import { isWorkspaceRole } from "../workspace-policy";
import { mayBeApp } from "./apps";
import { connectionsOf, disconnect } from "./connections.server";
import { chooseSpace } from "./quizzes.server";

/** Where a teacher's apps could save quizzes, their own classroom first. */
async function spacesOf(userId: string) {
  if (!workspaceMode(env)) return [];
  const rows = await database()
    .select({
      id: organization.id,
      name: organization.name,
      role: member.role,
      own: hostedTenant.userId,
    })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .leftJoin(
      hostedTenant,
      and(
        eq(hostedTenant.organizationId, organization.id),
        eq(hostedTenant.userId, userId),
      ),
    )
    .where(eq(member.userId, userId))
    .orderBy(member.createdAt, member.id);
  return rows
    .filter(({ role }) => isWorkspaceRole(role))
    .sort((a, b) => Number(Boolean(b.own)) - Number(Boolean(a.own)))
    .map(({ id, name }) => ({ id, name }));
}

/** What the Allow page needs to know. */
export const getAiAppsState = createServerFn({ method: "GET" }).handler(
  async () => {
    const enabled = authConfigured(env) && aiAppsEnabled(env);
    const session = enabled
      ? await getTeacherSession(getRequestHeaders())
      : null;
    return {
      enabled,
      teacher: session ? { email: session.user.email } : null,
      spaces: session ? await spacesOf(session.user.id) : [],
      active: session?.session.activeOrganizationId ?? null,
    };
  },
);
export const listAiApps = createServerFn({ method: "GET" }).handler(
  async () => {
    const teacher = await requireTeacher(getRequestHeaders());
    const [apps, spaces] = await Promise.all([
      connectionsOf(database(), teacher.id),
      spacesOf(teacher.id),
    ]);
    return { apps, spaces };
  },
);
/** Before the app is let in, so its first quiz already goes to the right place. */
export const chooseAiAppSpace = createServerFn({ method: "POST" })
  .validator((value: unknown) =>
    z
      .object({
        app: z.string().min(1).max(300).refine(mayBeApp),
        space: z.string().min(1).max(100),
      })
      .parse(value),
  )
  .handler(async ({ data }) => {
    const teacher = await requireTeacher(getRequestHeaders());
    await chooseSpace(database(), teacher.id, data.app, data.space);
    return { success: true };
  });
export const disconnectAiApp = createServerFn({ method: "POST" })
  .validator((value: unknown) => z.string().min(1).max(300).parse(value))
  .handler(async ({ data }) => {
    const teacher = await requireTeacher(getRequestHeaders());
    await disconnect(database(), teacher.id, data);
    return { success: true };
  });
