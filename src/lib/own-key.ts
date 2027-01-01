import { z } from "zod";

/** Newest first. Each is billed by Anthropic to whoever owns the key. */
export const claudeModels = [
  { id: "claude-opus-5-6", name: "Opus 5.6", about: "Strongest" },
  { id: "claude-sonnet-5-6", name: "Sonnet 5.6", about: "Half the price" },
  { id: "claude-haiku-5-5", name: "Haiku 5.5", about: "Cheapest" },
] as const;

/** A teacher’s own Claude key. It is sent with a request and never stored here. */
export const ownKeySchema = z.object({
  model: z.enum(claudeModels.map(({ id }) => id)),
  key: z.string().regex(/^sk-ant-[\w-]{8,400}$/, "That is not a Claude key."),
});
export type OwnKey = z.infer<typeof ownKeySchema>;

const STORAGE_KEY = "funkwiz:own-claude-key";

/**
 * The key kept in this browser for this teacher. On a shared computer, one that
 * somebody else left behind is removed instead of being used.
 */
export function readOwnKey(teacherId: string): OwnKey | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    const own = ownKeySchema.safeParse(saved);
    if (own.success && saved.teacherId === teacherId) return own.data;
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage is blocked or damaged, so there is no key to use.
  }
  return null;
}

/** False when the browser refused to keep it. */
export function saveOwnKey(teacherId: string, own: OwnKey) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...own, teacherId }));
    return true;
  } catch {
    return false;
  }
}

export function forgetOwnKey() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing could have been kept.
  }
}
