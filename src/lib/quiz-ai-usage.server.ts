export type AiUsageScope = { type: "user" | "workspace"; id: string };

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

/** Zero means unlimited, except in Hosted mode where it selects the default cap. */
export function configuredDailyLimit(raw: string | undefined, hosted = false) {
  const limit = Number(raw?.trim() || 0);
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > 1_000_000)
    throw new Error(
      "The AI daily generation limit must be an integer from 0 to 1,000,000.",
    );
  return limit === 0 && hosted ? HOSTED_DAILY_LIMIT : limit;
}

export async function aiUsageToday(
  db: D1Database,
  scope: AiUsageScope,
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
  scope: AiUsageScope,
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
