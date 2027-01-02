export type DeletionBlock =
  | { reason: "open-game"; title: string }
  | { reason: "only-owner"; title: string };

const openGame =
  "SELECT title FROM live_session WHERE owner_id = ?1 AND status IN ('lobby','active') AND expires_at > ?2";
// The only owner of a workspace that other people still use.
const onlyOwner = `SELECT organization.name AS title FROM member mine
  JOIN organization ON organization.id = mine.organization_id
  WHERE mine.user_id = ?1 AND mine.role = 'owner'
  AND EXISTS (SELECT 1 FROM member other WHERE other.organization_id = mine.organization_id AND other.user_id != ?1)
  AND NOT EXISTS (SELECT 1 FROM member other WHERE other.organization_id = mine.organization_id AND other.user_id != ?1 AND other.role = 'owner')`;
const soleWorkspaces = `SELECT mine.organization_id FROM member mine WHERE mine.user_id = ?1
  AND NOT EXISTS (SELECT 1 FROM member other WHERE other.organization_id = mine.organization_id AND other.user_id != ?1)`;
const nextOwner = (table: string) =>
  `(SELECT member.user_id FROM member WHERE member.organization_id = ${table}.workspace_id AND member.role = 'owner' AND member.user_id != ?1 ORDER BY member.created_at, member.id LIMIT 1)`;

export async function deletionBlock(
  db: D1Database,
  userId: string,
  now = Date.now(),
): Promise<DeletionBlock | null> {
  const game = await db
    .prepare(`${openGame} LIMIT 1`)
    .bind(userId, now)
    .first<{ title: string }>();
  if (game) return { reason: "open-game", title: game.title };
  const workspace = await db
    .prepare(`${onlyOwner} LIMIT 1`)
    .bind(userId)
    .first<{ title: string }>();
  return workspace ? { reason: "only-owner", title: workspace.title } : null;
}

/**
 * Removes a teacher. Work shared with other people's workspaces passes to an
 * owner there; everything else belonging to the teacher is deleted.
 */
export async function deleteTeacher(
  db: D1Database,
  userId: string,
  now = Date.now(),
) {
  const run = (sql: string, ...extra: unknown[]) =>
    db.prepare(sql).bind(userId, ...extra);
  // A D1 batch is one transaction, so a failed statement undoes all of them.
  await db.batch([
    // Re-checks the blocks inside the transaction: if one now applies, the null
    // workspace breaks a NOT NULL rule and nothing is deleted.
    run(
      `INSERT INTO workspace_audit(id, workspace_id, action, created_at) SELECT 'blocked', NULL, 'blocked', 0 WHERE EXISTS (${openGame}) OR EXISTS (${onlyOwner})`,
      now,
    ),
    run(`DELETE FROM quiz WHERE workspace_id IN (${soleWorkspaces})`),
    run(`DELETE FROM live_session WHERE workspace_id IN (${soleWorkspaces})`),
    run(
      `DELETE FROM quiz_ai_usage WHERE scope_type = 'workspace' AND scope_id IN (${soleWorkspaces})`,
    ),
    run(`DELETE FROM organization WHERE id IN (${soleWorkspaces})`),
    // Also covers workspaces this teacher has already left.
    run(
      `UPDATE quiz SET owner_id = ${nextOwner("quiz")} WHERE owner_id = ?1 AND visibility = 'workspace' AND ${nextOwner("quiz")} IS NOT NULL`,
    ),
    run(
      `UPDATE live_session SET owner_id = ${nextOwner("live_session")} WHERE owner_id = ?1 AND report IS NOT NULL AND ${nextOwner("live_session")} IS NOT NULL`,
    ),
    run(
      "DELETE FROM invitation WHERE email = (SELECT email FROM user WHERE id = ?1)",
    ),
    run(
      "DELETE FROM quiz_ai_usage WHERE scope_type IN ('user','own-key','ai-app') AND scope_id = ?1",
    ),
    run("DELETE FROM verification WHERE value = ?1"),
    run("DELETE FROM user WHERE id = ?1"),
  ]);
}
