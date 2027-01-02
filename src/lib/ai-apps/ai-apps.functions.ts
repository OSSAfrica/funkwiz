import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { z } from "zod";
import { env } from "cloudflare:workers";
import { aiAppsEnabled, authConfigured } from "../auth-policy";
import { database, getTeacherSession, requireTeacher } from "../auth.server";
import { connectionsOf, disconnect } from "./connections.server";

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
    };
  },
);
export const listAiApps = createServerFn({ method: "GET" }).handler(
  async () => {
    const teacher = await requireTeacher(getRequestHeaders());
    return connectionsOf(database(), teacher.id);
  },
);
export const disconnectAiApp = createServerFn({ method: "POST" })
  .validator((value: unknown) => z.string().min(1).max(300).parse(value))
  .handler(async ({ data }) => {
    const teacher = await requireTeacher(getRequestHeaders());
    await disconnect(database(), teacher.id, data);
    return { success: true };
  });
