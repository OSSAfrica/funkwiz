import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { eq } from "drizzle-orm";
import { user } from "@/db/schema";
import { database, requireTeacher } from "./auth.server";
import { parsePhoto } from "./avatar";

export const saveTeacherPhoto = createServerFn({ method: "POST" })
  .validator(parsePhoto)
  .handler(async ({ data }) => {
    const teacher = await requireTeacher(getRequestHeaders());
    await database()
      .update(user)
      .set({ image: data, updatedAt: new Date() })
      .where(eq(user.id, teacher.id));
    return { success: true };
  });
