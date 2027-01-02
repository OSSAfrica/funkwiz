/** Activity in words. The person's name follows, after a colon. */
const labels: Record<string, string> = {
  "organization.created": "set this up",
  "workspace.created": "created this workspace",
  "workspace.renamed": "changed the name",
  "logo.changed": "changed the logo",
  "logo.removed": "removed the logo",
  "ownership.transferred": "made someone else the owner",
  "closing.started": "started closing this workspace",
  "closing.stopped": "stopped the closing",
  "member.left": "left",
  "member.paused": "paused someone’s access",
  "member.let-back-in": "let someone back in",
  "member.removed": "removed someone",
  "member.role-changed": "changed someone’s role",
  "member.joined-by-link": "joined with the join link",
  "member.joined-by-domain": "joined with a school email",
  "work.handed-over": "handed shared work to a colleague",
  "invitation.created": "invited someone",
  "invitation.canceled": "revoked an invitation",
  "invitation.accepted": "accepted an invitation",
  "join-request.approved": "approved a request to join",
  "join-request.declined": "declined a request to join",
};
export const activityLabel = (action: string) =>
  labels[action] ?? action.replaceAll(".", " ").replaceAll("-", " ");
