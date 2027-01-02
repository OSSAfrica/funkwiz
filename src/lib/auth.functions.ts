import { sendAccountNotification } from "./auth-email.server";
import { selectedEmailProvider } from "./email-settings.server";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  deleteTeacher,
  deletionBlock,
  type DeletionBlock,
} from "./account-deletion.server";
import { account, user } from "@/db/schema";
import { ownPhoto } from "./avatar";
import {
  aiAppsEnabled,
  authConfigured,
  githubProvider,
  googleProvider,
  hostedMode,
  legalOperator,
  passwordAuthEnabled,
  resetEmailConfigured,
  teacherEmail,
  schoolMode,
  turnstileKeys,
  workspaceMode,
} from "./auth-policy";
import {
  createAuth,
  database,
  getTeacherSession,
  requireTeacher,
} from "./auth.server";

export const getTeacher = createServerFn({ method: "GET" }).handler(
  async () => {
    const session = await getTeacherSession(getRequestHeaders());
    return session
      ? {
          id: session.user.id,
          name: session.user.name,
          email: session.user.email,
          photo: ownPhoto(session.user.image),
        }
      : null;
  },
);
export const getLoginOptions = createServerFn({ method: "GET" }).handler(
  async () => {
    if (!authConfigured(env))
      return {
        configured: false,
        googleEnabled: false,
        githubEnabled: false,
        passwordEnabled: false,
        registrationOpen: false,
        school: workspaceMode(env),
        hosted: hostedMode(env),
        turnstileSiteKey: undefined,
        legal: false,
      };
    if (hostedMode(env))
      return {
        configured: true,
        googleEnabled: Boolean(googleProvider(env)),
        githubEnabled: Boolean(githubProvider(env)),
        passwordEnabled: passwordAuthEnabled(env),
        registrationOpen: true,
        school: true,
        hosted: true,
        turnstileSiteKey: turnstileKeys(env)?.siteKey,
        legal: Boolean(legalOperator(env)),
      };
    const existing = await database()
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, teacherEmail(env)))
      .get();
    return {
      configured: true,
      school: schoolMode(env),
      hosted: false,
      turnstileSiteKey: undefined,
      legal: false,
      googleEnabled: Boolean(googleProvider(env)),
      githubEnabled: false,
      passwordEnabled: true,
      registrationOpen:
        !existing && (env.TEACHER_SETUP_TOKEN?.length ?? 0) >= 32,
    };
  },
);
/** Who runs this service; the pages exist only in Hosted mode. */
export const getLegalDetails = createServerFn({ method: "GET" }).handler(
  async () => ({
    hosted: hostedMode(env),
    operator: legalOperator(env) ?? null,
  }),
);
export const getPasswordStatus = createServerFn({ method: "GET" }).handler(
  async () => {
    const teacher = await requireTeacher(getRequestHeaders());
    const accounts = await database()
      .select({ provider: account.providerId, password: account.password })
      .from(account)
      .where(eq(account.userId, teacher.id));
    return {
      hasPassword: accounts.some(
        (account) =>
          account.provider === "credential" && Boolean(account.password),
      ),
      passwordAuthEnabled: passwordAuthEnabled(env),
      // Elsewhere the installation owner manages people and data directly.
      canDelete: hostedMode(env),
      aiAppsEnabled: aiAppsEnabled(env),
      aiEnabled: (env.QUIZ_AI_ENABLED as string) !== "false",
    };
  },
);
const DELETION_SIGN_IN_AGE = 60 * 60_000;
export const deleteAccount = createServerFn({ method: "POST" })
  .validator((value: unknown) =>
    z.object({ email: z.string().max(254) }).parse(value),
  )
  .handler(
    async ({
      data,
    }): Promise<
      | { status: "deleted" | "sign-in-again" | "wrong-email" }
      | ({ status: "blocked" } & DeletionBlock)
    > => {
      if (!hostedMode(env))
        throw new Error("Accounts are managed by the installation owner.");
      const session = await getTeacherSession(getRequestHeaders());
      if (!session) return { status: "sign-in-again" };
      // A recent sign-in protects an unattended browser for every provider.
      if (
        Date.now() - new Date(session.session.createdAt).getTime() >
        DELETION_SIGN_IN_AGE
      )
        return { status: "sign-in-again" };
      if (data.email.trim().toLowerCase() !== session.user.email.toLowerCase())
        return { status: "wrong-email" };
      const block = await deletionBlock(env.DB, session.user.id);
      if (block) return { status: "blocked", ...block };
      await deleteTeacher(env.DB, session.user.id);
      return { status: "deleted" };
    },
  );
export const addPassword = createServerFn({ method: "POST" })
  .validator((value: unknown) => {
    if (
      !value ||
      typeof value !== "object" ||
      !("password" in value) ||
      typeof value.password !== "string" ||
      value.password.length < 12 ||
      value.password.length > 128
    )
      throw new Error("Choose a password with 12–128 characters.");
    return { password: value.password };
  })
  .handler(async ({ data }) => {
    if (!passwordAuthEnabled(env))
      throw new Error("Password sign-in is not available on this service.");
    const headers = getRequestHeaders();
    const teacher = await requireTeacher(headers);
    await createAuth().api.setPassword({
      headers,
      body: { newPassword: data.password },
    });
    await sendAccountNotification(env, teacher, "password-changed");
    return { success: true };
  });

export const getRecoveryOptions = createServerFn({ method: "GET" }).handler(
  async () => ({
    configured: authConfigured(env) && passwordAuthEnabled(env),
    school: schoolMode(env),
    hosted: hostedMode(env),
    turnstileSiteKey: turnstileKeys(env)?.siteKey,
    setupCodeEnabled:
      !hostedMode(env) &&
      authConfigured(env) &&
      (env.TEACHER_SETUP_TOKEN?.length ?? 0) >= 32,
    emailEnabled:
      authConfigured(env) &&
      resetEmailConfigured(env, await selectedEmailProvider(env)),
  }),
);
