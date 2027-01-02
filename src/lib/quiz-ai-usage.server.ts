export type AiUsageScope = {
  type: "user" | "workspace";
  id: string;
};
type StoredScope =
  | AiUsageScope
  | { type: "installation" | "own-key" | "ai-app"; id: string };

export function usageScope(scope: {
  workspaceId: string | null;
  user: { id: string };
}): AiUsageScope {
  return scope.workspaceId
    ? { type: "workspace", id: scope.workspaceId }
    : { type: "user", id: scope.user.id };
}

const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Public signup must not expose the operator to unlimited AI charges. */
export const HOSTED_DAILY_LIMIT = 20;
/** More signups must not mean more spending than the operator planned for. */
export const HOSTED_TOTAL_DAILY_LIMIT = 200;
/** For each teacher who uses their own Claude key. */
export const OWN_KEY_DAILY_LIMIT = 200;
const installation: StoredScope = { type: "installation", id: "all" };

/** Zero means unlimited, except in Hosted mode where it selects the default cap. */
export function configuredDailyLimit(
  raw: string | undefined,
  hosted = false,
  hostedDefault = HOSTED_DAILY_LIMIT,
) {
  const limit = Number(raw?.trim() || 0);
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > 1_000_000)
    throw new Error(
      "The AI daily generation limit must be an integer from 0 to 1,000,000.",
    );
  return limit === 0 && hosted ? hostedDefault : limit;
}

export async function aiUsageToday(
  db: D1Database,
  scope: StoredScope,
  now = Date.now(),
) {
  const row = await db
    .prepare(
      "SELECT generation_count FROM quiz_ai_usage WHERE scope_type = ? AND scope_id = ? AND day_key = ?",
    )
    .bind(scope.type, scope.id, utcDay(now))
    .first<{ generation_count: number }>();
  return row?.generation_count ?? 0;
}

/** Counts an attempt atomically; returns null when the daily limit is spent. */
export async function reserveDailyGeneration(
  db: D1Database,
  scope: StoredScope,
  dailyLimit: number,
  now = Date.now(),
) {
  return db
    .prepare(
      `INSERT INTO quiz_ai_usage (scope_type, scope_id, day_key, generation_count, updated_at)
     VALUES (?, ?, ?, 1, ?)
     ON CONFLICT(scope_type, scope_id) DO UPDATE SET
       day_key = excluded.day_key,
       generation_count = CASE
         WHEN quiz_ai_usage.day_key = excluded.day_key
           THEN quiz_ai_usage.generation_count + 1
         ELSE 1
       END,
       updated_at = excluded.updated_at
     WHERE ? = 0 OR CASE
       WHEN quiz_ai_usage.day_key = excluded.day_key
         THEN quiz_ai_usage.generation_count
       ELSE 0
     END < ?
     RETURNING generation_count`,
    )
    .bind(scope.type, scope.id, utcDay(now), now, dailyLimit, dailyLimit)
    .first<{ generation_count: number }>();
}

/** Applies both limits. A request the total refuses first costs nobody quota. */
export async function reserveGeneration(
  db: D1Database,
  scope: AiUsageScope,
  limits: { scope: number; total: number },
  now = Date.now(),
): Promise<"reserved" | "scope-limit" | "total-limit"> {
  if (
    limits.total > 0 &&
    (await aiUsageToday(db, installation, now)) >= limits.total
  )
    return "total-limit";
  if (!(await reserveDailyGeneration(db, scope, limits.scope, now)))
    return "scope-limit";
  return (await reserveDailyGeneration(db, installation, limits.total, now))
    ? "reserved"
    : "total-limit";
}
