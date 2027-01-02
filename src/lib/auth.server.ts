import { randomBytes } from "node:crypto";
import { sendAccountNotification, sendSignUpEmail } from "./auth-email.server";
import { env } from "cloudflare:workers";
import { betterAuth } from "better-auth";
import { captcha, organization } from "better-auth/plugins";
import {
  ownerAc,
  adminAc,
  memberAc,
} from "better-auth/plugins/organization/access";
import { registrationInvite, schoolEmailAllowed } from "./school-access.server";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { drizzle } from "drizzle-orm/d1";
import { and, eq, like } from "drizzle-orm";
import { lastWorkspace } from "./organizations.server";
import { MEMBERS_PER_ORGANIZATION } from "./organization-policy";
import { returnAfterSignUp } from "./return-to";
import { teacherRecovery } from "./recovery.server";
import { setupCodeMatches } from "./setup-code.server";
import { AI_APP_DISABLED_PATHS, aiAppPlugins } from "./ai-apps/sign-in.server";
import * as schema from "@/db/schema";
import {
  aiAppsEnabled,
  authConfigured,
  githubProvider,
  googleProvider,
  hostedMode,
  isTeacher,
  passwordAuthEnabled,
  schoolMode,
  teacherEmail,
  trustedOrigins,
  turnstileKeys,
  workspaceMode,
} from "./auth-policy";

export function database() {
  return drizzle(env.DB, { schema });
}
/** Keeps an invited teacher's place while they confirm their address. */
function invitationToken(callbackURL: string | null) {
  if (!callbackURL) return null;
  const url = new URL(callbackURL, env.BETTER_AUTH_URL);
  const token = url.searchParams.get("token") ?? "";
  return url.pathname === "/accept-invite" && /^[A-Za-z0-9_-]{43}$/.test(token)
    ? token
    : null;
}
export function createAuth(useStartCookies = true) {
  if (!authConfigured(env))
    throw new Error("Teacher sign-in is not configured.");
  const db = database();
  const google = googleProvider(env);
  const github = githubProvider(env);
  const passwords = passwordAuthEnabled(env);
  const turnstile = turnstileKeys(env);
  const origin = new URL(env.BETTER_AUTH_URL).origin;
  const school = schoolMode(env);
  const hosted = hostedMode(env);
  const workspacesEnabled = workspaceMode(env);
  async function ensureHostedTenant(user: { id: string; name: string }) {
    const displayName = user.name.trim().slice(0, 70) || "Teacher";
    const organizationId = crypto.randomUUID();
    const memberId = crypto.randomUUID();
    const slugBase =
      displayName
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 40) || "teacher";
    const slug = `${slugBase}-${user.id
      .replace(/[^a-zA-Z0-9]/g, "")
      .slice(0, 10)
      .toLowerCase()}`;
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO organization (id, name, slug, logo, metadata, created_at) SELECT ?, ?, ?, NULL, NULL, ? WHERE NOT EXISTS (SELECT 1 FROM hosted_tenant WHERE user_id = ?)",
      ).bind(organizationId, `${displayName}'s classroom`, slug, now, user.id),
      env.DB.prepare(
        "INSERT OR IGNORE INTO hosted_tenant (user_id, organization_id, plan, created_at) SELECT ?, ?, 'free', ? WHERE EXISTS (SELECT 1 FROM organization WHERE id = ?) AND NOT EXISTS (SELECT 1 FROM hosted_tenant WHERE user_id = ?)",
      ).bind(user.id, organizationId, now, organizationId, user.id),
      env.DB.prepare(
        "INSERT OR IGNORE INTO member (id, organization_id, user_id, role, created_at) SELECT ?, organization_id, ?, 'owner', ? FROM hosted_tenant WHERE user_id = ?",
      ).bind(memberId, user.id, now, user.id),
    ]);
    return db
      .select({ organizationId: schema.hostedTenant.organizationId })
      .from(schema.hostedTenant)
      .where(eq(schema.hostedTenant.userId, user.id))
      .get();
  }
  /**
   * Work made before this installation became Hosted belongs to no workspace, so
   * its owner could not see it. A game still in play moves at a later sign-in.
   */
  async function adoptPersonalLibrary(userId: string, organizationId: string) {
    const now = Date.now();
    const quizzes = "owner_id = ? AND workspace_id IS NULL";
    const games = `${quizzes} AND (status NOT IN ('lobby', 'active') OR expires_at <= ?)`;
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workspace_audit (id, workspace_id, actor_id, action, created_at) SELECT ?, ?, ?, 'library.migrated', ? WHERE EXISTS (SELECT 1 FROM quiz WHERE ${quizzes}) OR EXISTS (SELECT 1 FROM live_session WHERE ${games})`,
      ).bind(
        crypto.randomUUID(),
        organizationId,
        userId,
        now,
        userId,
        userId,
        now,
      ),
      env.DB.prepare(
        `UPDATE quiz SET workspace_id = ?, visibility = 'private' WHERE ${quizzes}`,
      ).bind(organizationId, userId),
      env.DB.prepare(
        `UPDATE live_session SET workspace_id = ? WHERE ${games}`,
      ).bind(organizationId, userId, now),
    ]);
  }
  const workspaces = organization({
    roles: { owner: ownerAc, admin: adminAc, teacher: memberAc },
    creatorRole: "owner",
    membershipLimit: MEMBERS_PER_ORGANIZATION,
    disableOrganizationDeletion: true,
    invitationExpiresIn: 48 * 60 * 60,
    allowUserToCreateOrganization: async (user) =>
      school &&
      (isTeacher(user.email, env) ||
        Boolean(
          await db
            .select({ id: schema.member.id })
            .from(schema.member)
            .where(
              and(
                eq(schema.member.userId, user.id),
                eq(schema.member.role, "owner"),
              ),
            )
            .get(),
        )),
  });
  return betterAuth({
    appName: "Funkwiz",
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema,
      transaction: false,
    }),
    trustedOrigins: trustedOrigins(env),
    emailAndPassword: {
      enabled: passwords,
      // Individual installs prove identity with a setup code or an invitation.
      requireEmailVerification: hosted,
      // The form reports the same result either way; only the inbox owner learns
      // the address is taken. Recovery also replaces a stranger's password.
      onExistingUserSignUp: async ({ user }) => {
        const token = randomBytes(32).toString("base64url");
        const now = new Date();
        await db.insert(schema.verification).values({
          id: crypto.randomUUID(),
          identifier: `reset-password:${token}`,
          value: user.id,
          expiresAt: new Date(now.getTime() + 30 * 60_000),
          createdAt: now,
          updatedAt: now,
        });
        await sendSignUpEmail(env, user.email, {
          kind: "account-exists",
          resetUrl: `${origin}/reset-password?token=${token}`,
        });
      },
      minPasswordLength: 12,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 30 * 60,
      onPasswordReset: async ({ user }) => {
        // A used reset link proves control of the inbox.
        if (hosted && !user.emailVerified)
          await db
            .update(schema.user)
            .set({ emailVerified: true, updatedAt: new Date() })
            .where(eq(schema.user.id, user.id));
        await db
          .delete(schema.verification)
          .where(
            and(
              eq(schema.verification.value, user.id),
              like(schema.verification.identifier, "reset-password:%"),
            ),
          );
      },
    },
    ...(hosted
      ? {
          emailVerification: {
            sendOnSignUp: true,
            sendOnSignIn: true,
            expiresIn: 60 * 60,
            // No automatic session: confirming an address somebody else
            // registered must not adopt the password they chose.
            autoSignInAfterVerification: false,
            sendVerificationEmail: async ({ user, url, token }) => {
              const link = new URL("/verify-email", origin);
              link.searchParams.set("token", token);
              const invite = invitationToken(
                new URL(url).searchParams.get("callbackURL"),
              );
              if (invite) link.searchParams.set("invite", invite);
              const next = returnAfterSignUp(
                new URL(url).searchParams.get("callbackURL"),
                origin,
              );
              if (next) link.searchParams.set("next", next);
              await sendSignUpEmail(env, user.email, {
                kind: "verify-email",
                verifyUrl: link.href,
              });
            },
            afterEmailVerification: async (user) => {
              await sendAccountNotification(env, user, "welcome");
            },
          },
        }
      : {}),
    // Workspace operations are exposed only through our scoped server functions.
    disabledPaths: [
      "/request-password-reset",
      ...Object.values(workspaces.endpoints).map((endpoint) => endpoint.path),
      ...AI_APP_DISABLED_PATHS,
    ],
    socialProviders: {
      ...(google
        ? { google: { ...google, requireEmailVerification: true } }
        : {}),
      ...(github
        ? { github: { ...github, requireEmailVerification: true } }
        : {}),
    },
    account: {
      // Hosted links only when the provider itself verified the address.
      accountLinking: {
        enabled: true,
        trustedProviders: hosted ? [] : ["google"],
      },
    },
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
    advanced: {
      disableOriginCheck: false,
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 120,
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-up/email": { window: 60, max: 5 },
        "/send-verification-email": { window: 60, max: 3 },
        "/verify-email": { window: 60, max: 10 },
        "/reset-with-setup-code": { window: 60, max: 5 },
        "/request-teacher-password-reset": { window: 60, max: 3 },
        "/reset-password": { window: 60, max: 5 },
        // Everyone who uses Claude looks this up from the same few addresses.
        "/.well-known/*": { window: 60, max: 600 },
      },
    },
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        const recovered =
          ctx.path === "/reset-password" ||
          ctx.path === "/reset-with-setup-code";
        if (ctx.path !== "/change-password" && !recovered) return;
        const result = ctx.context.returned;
        if (
          !result ||
          result instanceof APIError ||
          (result instanceof Response && !result.ok)
        )
          return;
        if (recovered) {
          // Run after proof invalidation and session revocation have completed.
          await sendAccountNotification(
            env,
            {
              email:
                (ctx.context as { recoveryEmail?: string }).recoveryEmail ||
                teacherEmail(env),
            },
            "password-changed",
          );
        } else if (ctx.context.session?.user)
          await sendAccountNotification(
            env,
            ctx.context.session.user,
            "password-changed",
          );
      }),
      before: createAuthMiddleware(async (ctx) => {
        if (
          !passwords &&
          [
            "/change-password",
            "/set-password",
            "/reset-password",
            "/sign-in/email",
            "/sign-up/email",
          ].includes(ctx.path)
        )
          throw new APIError("FORBIDDEN", {
            message: "Password sign-in is not available on this service.",
          });
        if (ctx.path.startsWith("/organization/") && !workspacesEnabled)
          throw new APIError("FORBIDDEN", {
            message: "School mode is not enabled.",
          });
        if (
          ctx.path === "/reset-password" &&
          typeof ctx.body?.token === "string"
        ) {
          const proof = await db
            .select({ userId: schema.verification.value })
            .from(schema.verification)
            .where(
              eq(
                schema.verification.identifier,
                `reset-password:${ctx.body.token}`,
              ),
            )
            .get();
          if (proof) {
            const recovering = await db
              .select({ email: schema.user.email })
              .from(schema.user)
              .where(eq(schema.user.id, proof.userId))
              .get();
            if (recovering)
              (ctx.context as { recoveryEmail?: string }).recoveryEmail =
                recovering.email;
          }
        }
        if (hosted) {
          if (
            ctx.path === "/sign-up/email" &&
            !/^.{1,100}$/u.test(String(ctx.body?.name ?? "").trim())
          )
            throw new APIError("BAD_REQUEST", {
              message: "Enter your name using up to 100 characters.",
            });
          // Public signup has no setup code or invitation requirement.
          return;
        }
        if (ctx.path === "/sign-in/email" || ctx.path === "/sign-up/email") {
          if (
            !isTeacher(ctx.body?.email, env) &&
            !(
              school &&
              typeof ctx.body?.email === "string" &&
              (await schoolEmailAllowed(ctx.body.email, env))
            )
          )
            throw new APIError("FORBIDDEN", {
              message: "This workspace is reserved for its teacher.",
            });
        }
        if (ctx.path === "/sign-up/email" && !isTeacher(ctx.body?.email, env)) {
          if (
            !(await registrationInvite(
              ctx.headers?.get("x-workspace-invitation") ?? "",
              ctx.body?.email ?? "",
              env,
            ))
          )
            throw new APIError("FORBIDDEN", {
              message:
                "Use your private workspace invitation to create an account.",
            });
        }
        if (ctx.path === "/sign-up/email" && isTeacher(ctx.body?.email, env)) {
          const provided = ctx.headers?.get("x-teacher-setup-code") ?? "";
          const expected = env.TEACHER_SETUP_TOKEN ?? "";
          const valid = setupCodeMatches(provided, expected);
          if (!valid)
            throw new APIError("FORBIDDEN", {
              message:
                "Enter the private teacher setup code to create your account.",
            });
          const existing = await db
            .select({ id: schema.user.id })
            .from(schema.user)
            .where(eq(schema.user.email, teacherEmail(env)))
            .get();
          if (existing)
            throw new APIError("FORBIDDEN", {
              message: "The teacher account is already set up. Please sign in.",
            });
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const passwordSignUp = ctx?.path === "/sign-up/email";
            if (hosted) {
              if (!user.emailVerified && !passwordSignUp)
                throw new APIError("FORBIDDEN", {
                  message: "Your provider has not verified this email address.",
                  code: "email_not_verified",
                });
              return {
                data: { ...user, email: user.email.trim().toLowerCase() },
              };
            }
            if (
              !isTeacher(user.email, env) &&
              !(school && (await schoolEmailAllowed(user.email, env)))
            )
              throw new APIError("FORBIDDEN", {
                message: "This workspace is reserved for its teacher.",
              });
            if (!passwordSignUp && !user.emailVerified)
              throw new APIError("FORBIDDEN", {
                message: "Use your verified teacher Google account.",
              });
            if (
              school &&
              passwordSignUp &&
              !isTeacher(user.email, env) &&
              !(await registrationInvite(
                ctx.headers?.get("x-workspace-invitation") ?? "",
                user.email,
                env,
              ))
            )
              throw new APIError("FORBIDDEN", {
                message: "A valid invitation is required.",
              });
            return {
              data: { ...user, email: user.email.trim().toLowerCase() },
            };
          },
          after: async (user) => {
            // A password signup gets its workspace and welcome once confirmed.
            if (hosted && !user.emailVerified) return;
            if (hosted) await ensureHostedTenant(user);
            await sendAccountNotification(env, user, "welcome");
          },
        },
        update: {
          before: async (user) => {
            if (
              user.email &&
              !isTeacher(user.email, env) &&
              !(school && (await schoolEmailAllowed(user.email, env))) &&
              !(hosted && user.emailVerified)
            )
              throw new APIError("FORBIDDEN", {
                message: "The teacher email cannot be changed here.",
              });
            return { data: user };
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const owner = await db
              .select({
                email: schema.user.email,
                name: schema.user.name,
                emailVerified: schema.user.emailVerified,
              })
              .from(schema.user)
              .where(eq(schema.user.id, session.userId))
              .get();
            if (!owner)
              throw new APIError("FORBIDDEN", {
                message: "Teacher access is required.",
              });
            if (hosted) {
              const tenant = await ensureHostedTenant({
                id: session.userId,
                name: owner.name,
              });
              if (!owner.emailVerified || !tenant)
                throw new APIError("FORBIDDEN", {
                  message: "A verified email address is required.",
                });
              await adoptPersonalLibrary(session.userId, tenant.organizationId);
              return {
                data: {
                  ...session,
                  activeOrganizationId:
                    (await lastWorkspace(env.DB, session.userId)) ??
                    tenant.organizationId,
                },
              };
            }
            if (!(await schoolEmailAllowed(owner.email, env)))
              throw new APIError("FORBIDDEN", {
                message: "Teacher access is required.",
              });
            return { data: session };
          },
        },
      },
    },
    plugins: [
      teacherRecovery(env),
      workspaces,
      ...(turnstile
        ? [
            captcha({
              provider: "cloudflare-turnstile",
              secretKey: turnstile.secretKey,
              endpoints: ["/sign-up/email", "/request-teacher-password-reset"],
            }),
          ]
        : []),
      ...(aiAppsEnabled(env) ? aiAppPlugins(env.BETTER_AUTH_URL) : []),
      ...(useStartCookies ? [tanstackStartCookies()] : []),
    ],
  });
}
export async function getTeacherSession(
  headers: Headers,
  useStartCookies = true,
) {
  if (!authConfigured(env)) return null;
  const session = await createAuth(useStartCookies).api.getSession({ headers });
  if (!session) return null;
  if (!hostedMode(env))
    return (await schoolEmailAllowed(session.user.email, env)) ? session : null;
  if (!session.user.emailVerified) return null;
  // A session from before the switch to Hosted has no workspace to open. Signing
  // in again creates one and brings the older library along.
  if (
    !session.session.activeOrganizationId &&
    !(await env.DB.prepare("SELECT 1 FROM hosted_tenant WHERE user_id = ?")
      .bind(session.user.id)
      .first())
  )
    return null;
  return session;
}
export async function requireTeacher(headers: Headers) {
  const session = await getTeacherSession(headers);
  if (!session)
    throw new Error("Your session has ended. Sign in again to continue.");
  return session.user;
}
