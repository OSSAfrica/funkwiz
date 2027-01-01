import { authClient } from "./auth-client";
import { forgetOwnKey } from "./own-key";

/** Ends the session, and leaves nothing of the teacher’s on a shared computer. */
export async function endSession() {
  const result = await authClient.signOut();
  if (result.error) throw new Error("Sign out failed");
  forgetOwnKey();
}

export async function signOutTeacher() {
  await endSession();
  // A full navigation discards cached teacher pages and in-memory account data.
  window.location.replace("/login");
}
