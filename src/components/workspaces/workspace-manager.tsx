import { useState, type FormEvent } from "react";
import { useRouter } from "@tanstack/react-router";
import { Check, Copy, ShieldCheck } from "lucide-react";
import { PersonAvatar } from "@/components/person-avatar";
import { LocalDate } from "@/components/local-date";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { invitedEmails } from "@/lib/organization-policy";
import { PAUSED } from "@/lib/workspace-policy";
import {
  cancelWorkspaceInvitation,
  changeWorkspaceMember,
  inviteWorkspaceTeacher,
  type WorkspaceState,
  type getWorkspaceManagement,
} from "@/lib/workspaces.functions";
import { activityLabel } from "./activity-label";
import { JoiningSettings } from "./joining-settings";
import { roleLabel } from "./role-label";
import { WorkspaceSettings } from "./workspace-settings";

export const workspaceTabs = [
  "members",
  "invitations",
  "joining",
  "activity",
  "settings",
] as const;
export type WorkspaceTab = (typeof workspaceTabs)[number];
type ActiveWorkspace = NonNullable<WorkspaceState["active"]>;
type Management = Awaited<ReturnType<typeof getWorkspaceManagement>>;
type InviteResult = { email: string; url?: string; note: string };

export function WorkspaceManager({
  active,
  hosted,
  data,
  tab,
  onTab,
}: {
  active: ActiveWorkspace;
  hosted: boolean;
  data: Management;
  tab: WorkspaceTab;
  onTab: (tab: WorkspaceTab) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [role, setRole] = useState<"admin" | "teacher">("teacher");
  const [sendEmail, setSendEmail] = useState(data.emailEnabled);
  const [link, setLink] = useState("");
  const [linkInvitationId, setLinkInvitationId] = useState("");
  const [delivery, setDelivery] = useState("");
  const [copied, setCopied] = useState(false);
  const [results, setResults] = useState<InviteResult[]>([]);
  const [progress, setProgress] = useState("");
  const [asking, setAsking] = useState<{
    id: string;
    about: "pause" | "remove";
  } | null>(null);
  const locked = (person: Management["members"][number]) =>
    busy || (person.role === "owner" && data.role !== "owner");
  async function act(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      await router.invalidate();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "That change did not complete. Please refresh and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const { emails, invalid } = invitedEmails(
      String(new FormData(form).get("email") ?? ""),
    );
    setLink("");
    setResults([]);
    if (!emails.length || invalid.length) {
      setError(
        invalid.length
          ? `Check ${invalid.slice(0, 3).join(", ")}. Nothing was sent.`
          : "Enter at least one email address.",
      );
      return;
    }
    if (emails.length > 1) {
      await inviteMany(emails, form);
      return;
    }
    const [email] = emails;
    await act(async () => {
      const result = await inviteWorkspaceTeacher({
        data: { email, role, emailDelivery: sendEmail },
      });
      setLink(result.url);
      setLinkInvitationId(result.id);
      setCopied(false);
      setDelivery(
        result.sent
          ? "Invitation email sent."
          : result.emailRequested
            ? "Email could not be sent. Share this private link instead."
            : "Your private invitation link is ready.",
      );
    });
  }
  /** One at a time, so one refused address never stops the others. */
  async function inviteMany(emails: string[], form: HTMLFormElement) {
    if (data.invitesLeft != null && emails.length > data.invitesLeft) {
      setError(
        `You can send ${data.invitesLeft} more today. You entered ${emails.length}.`,
      );
      return;
    }
    await act(async () => {
      const done: InviteResult[] = [];
      for (const email of emails) {
        setProgress(`Inviting ${done.length + 1} of ${emails.length}…`);
        try {
          const result = await inviteWorkspaceTeacher({
            data: { email, role, emailDelivery: sendEmail },
          });
          done.push({
            email,
            url: result.url,
            note: result.sent
              ? "Email sent"
              : result.emailRequested
                ? "Email failed, share the link"
                : "Link ready",
          });
        } catch (cause) {
          done.push({
            email,
            note: cause instanceof Error ? cause.message : "Not invited",
          });
        }
        setResults([...done]);
      }
      setProgress("");
      form.reset();
    });
    setProgress("");
  }
  return (
    <div className="space-y-5">
      <p className="rounded-xl bg-secondary/60 p-3 text-sm">
        <ShieldCheck className="mr-2 inline" size={17} /> Admins and Owners can
        view every report in this workspace. Quiz drafts stay private until
        their author shares them.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Tabs value={tab} onValueChange={(next) => onTab(next as WorkspaceTab)}>
        <TabsList className="h-auto max-w-full flex-wrap justify-start">
          <TabsTrigger value="members">Members</TabsTrigger>
          <TabsTrigger value="invitations">Invitations</TabsTrigger>
          {data.joining && (
            <TabsTrigger value="joining">
              Joining
              {data.joining.requests.length > 0 &&
                ` (${data.joining.requests.length})`}
            </TabsTrigger>
          )}
          <TabsTrigger value="activity">Activity</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
        </TabsList>
        <TabsContent value="members" className="space-y-3">
          {data.members.map((person) => (
            <div
              key={person.id}
              className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border p-3"
            >
              <PersonAvatar
                seed={person.userId}
                photo={person.photo}
                size={40}
              />
              <div className="min-w-0 flex-1">
                <p className="font-bold break-words">
                  {person.name}
                  {person.userId === data.actorId ? " (you)" : ""}
                </p>
                <p className="break-all text-sm text-muted-foreground">
                  {person.email}
                </p>
              </div>
              {person.role === PAUSED ? (
                <span className="rounded-full bg-secondary px-2.5 py-1 text-xs font-bold">
                  Paused
                </span>
              ) : (
                <Select
                  value={person.role}
                  disabled={locked(person)}
                  onValueChange={(next) =>
                    void act(() =>
                      changeWorkspaceMember({
                        data: {
                          memberId: person.id,
                          role: next as "owner" | "admin" | "teacher",
                        },
                      }),
                    )
                  }
                >
                  <SelectTrigger
                    className="w-32"
                    aria-label={`Role for ${person.email}`}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="teacher">Teacher</SelectItem>
                    <SelectItem value="admin">Admin</SelectItem>
                    <SelectItem value="owner" disabled={data.role !== "owner"}>
                      Owner
                    </SelectItem>
                  </SelectContent>
                </Select>
              )}
              {person.userId !== data.actorId && (
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={locked(person)}
                    aria-label={`${person.role === PAUSED ? "Let back in" : "Pause"} ${person.name}`}
                    onClick={() =>
                      person.role === PAUSED
                        ? void act(() =>
                            changeWorkspaceMember({
                              data: {
                                memberId: person.id,
                                role: "teacher",
                              },
                            }),
                          )
                        : setAsking({ id: person.id, about: "pause" })
                    }
                  >
                    {person.role === PAUSED ? "Let back in" : "Pause"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={locked(person)}
                    aria-label={`Remove ${person.name}`}
                    onClick={() =>
                      setAsking({ id: person.id, about: "remove" })
                    }
                  >
                    Remove
                  </Button>
                </div>
              )}
              {asking?.id === person.id && (
                <ConfirmMember
                  key={asking.about}
                  person={person}
                  about={asking.about}
                  busy={busy}
                  hosted={hosted}
                  actorId={data.actorId}
                  colleagues={data.members.filter(
                    (other) => other.id !== person.id && other.role !== PAUSED,
                  )}
                  onCancel={() => setAsking(null)}
                  onConfirm={(handOverTo) =>
                    void act(async () => {
                      await changeWorkspaceMember({
                        data:
                          asking.about === "pause"
                            ? { memberId: person.id, pause: true }
                            : {
                                memberId: person.id,
                                remove: true,
                                handOverTo,
                              },
                      });
                      setAsking(null);
                    })
                  }
                />
              )}
            </div>
          ))}
        </TabsContent>
        <TabsContent value="invitations" className="space-y-5">
          <form onSubmit={invite} className="space-y-3 rounded-xl border p-4">
            <Label htmlFor="invited-email">Teacher email</Label>
            <Textarea
              id="invited-email"
              name="email"
              required
              rows={2}
              maxLength={10_000}
              aria-describedby="invited-email-help"
              placeholder="colleague@school.example"
              disabled={busy}
            />
            <p
              id="invited-email-help"
              className="text-sm text-muted-foreground"
            >
              Inviting several people? Paste their addresses, separated by
              commas or new lines.
              {data.invitesLeft != null &&
                ` You can send ${data.invitesLeft} more today.`}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Label htmlFor="invitation-role">Role</Label>
              <Select
                value={role}
                onValueChange={(value) => setRole(value as "admin" | "teacher")}
                disabled={busy}
              >
                <SelectTrigger id="invitation-role" className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="teacher">Teacher</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-3">
              <Switch
                id="send-invite-email"
                checked={sendEmail}
                onCheckedChange={setSendEmail}
                disabled={!data.emailEnabled || busy}
              />
              <Label htmlFor="send-invite-email">Email the invitation</Label>
            </div>
            {!data.emailEnabled && (
              <p className="text-sm text-muted-foreground">
                Email is not configured. You can share a private invitation link
                directly.
              </p>
            )}
            <Button type="submit" disabled={busy}>
              {busy ? progress || "Creating…" : "Create invitation"}
            </Button>
          </form>
          {results.length > 0 && (
            <InviteResults results={results} onError={setError} />
          )}
          {link && (
            <div className="space-y-2 rounded-xl bg-secondary p-4">
              <p role="status" className="font-bold">
                {delivery}
              </p>
              <Label htmlFor="invitation-link">Private invitation link</Label>
              <Input id="invitation-link" value={link} readOnly />
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    setCopied(true);
                  } catch {
                    setError("Select and copy the invitation link above.");
                  }
                }}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? "Copied" : "Copy invitation"}
              </Button>
              <p className="text-sm">
                Share only with the invited teacher. It expires after 48 hours
                and can be used once. Copy it before closing this dialog.
              </p>
            </div>
          )}
          {data.invitations.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No pending invitations. Your next teammate is a link away.
            </p>
          ) : (
            data.invitations.map((invite) => (
              <div
                key={invite.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3"
              >
                <div className="min-w-0">
                  <p className="break-all font-semibold">{invite.email}</p>
                  <p className="text-sm text-muted-foreground">
                    {roleLabel(invite.role)} ·{" "}
                    {new Date(invite.expiresAt).getTime() <= Date.now()
                      ? "Expired"
                      : "Pending"}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      await cancelWorkspaceInvitation({
                        data: invite.id,
                      });
                      if (linkInvitationId === invite.id) setLink("");
                    })
                  }
                >
                  Revoke invitation
                </Button>
              </div>
            ))
          )}
        </TabsContent>
        {data.joining && (
          <TabsContent value="joining" className="space-y-5">
            <JoiningSettings
              joining={data.joining}
              busy={busy}
              act={act}
              onError={setError}
            />
          </TabsContent>
        )}
        <TabsContent value="activity" className="space-y-2">
          <p className="text-sm text-muted-foreground">
            Recent workspace changes. Invitation secrets and learner answers are
            never included here.
          </p>
          {data.audit.map((event) => (
            <div className="rounded-xl border p-3 text-sm" key={event.id}>
              <p>
                <strong>{event.actor ?? "Deleted account"}</strong> ·{" "}
                {activityLabel(event.action)}
                {event.subject && event.subject !== event.actor && (
                  <>
                    : <strong>{event.subject}</strong>
                  </>
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                <LocalDate at={event.createdAt} time />
              </p>
            </div>
          ))}
        </TabsContent>
        <TabsContent value="settings" className="space-y-5">
          <WorkspaceSettings
            active={active}
            hosted={hosted}
            members={data.members}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

const NOBODY = "nobody";
function ConfirmMember({
  person,
  about,
  busy,
  hosted,
  actorId,
  colleagues,
  onCancel,
  onConfirm,
}: {
  person: Management["members"][number];
  about: "pause" | "remove";
  busy: boolean;
  hosted: boolean;
  actorId: string;
  colleagues: Management["members"];
  onCancel: () => void;
  onConfirm: (handOverTo: string | null) => void;
}) {
  const [recipient, setRecipient] = useState(actorId);
  const field = `hand-over-${person.id}`;
  return (
    <div className="w-full space-y-3 rounded-lg bg-secondary p-3 text-sm">
      {about === "pause" ? (
        <p>
          Pause {person.name}’s access? They can’t open this workspace or host
          here until you let them back in, as a Teacher. Nothing of theirs is
          deleted or moved.
        </p>
      ) : (
        <>
          <p>
            Remove {person.name}?{" "}
            {hosted
              ? "Their private drafts move to their own classroom."
              : "Their private drafts are kept in case you invite them again."}{" "}
            They need a new invitation to come back.
          </p>
          <div className="space-y-2">
            <Label htmlFor={field}>
              Who takes over their shared quizzes and finished reports?
            </Label>
            <Select
              value={recipient}
              onValueChange={setRecipient}
              disabled={busy}
            >
              <SelectTrigger
                id={field}
                className="w-full bg-background sm:w-80"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {colleagues.map((other) => (
                  <SelectItem key={other.id} value={other.userId}>
                    {other.name}
                    {other.userId === actorId ? " (you)" : ""}
                  </SelectItem>
                ))}
                <SelectItem value={NOBODY}>
                  Nobody, leave them in {person.name}’s name
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="destructive"
          disabled={busy}
          onClick={() => onConfirm(recipient === NOBODY ? null : recipient)}
        >
          {about === "pause" ? "Pause access" : "Remove access"}
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function InviteResults({
  results,
  onError,
}: {
  results: InviteResult[];
  onError: (message: string) => void;
}) {
  const [copied, setCopied] = useState("");
  const links = results.filter((result) => result.url);
  async function copy(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
    } catch {
      onError("Your browser blocked copying. Invite people one at a time.");
    }
  }
  return (
    <div className="space-y-3 rounded-xl bg-secondary p-4">
      <p role="status" className="font-bold">
        {links.length} of {results.length} invitations created
      </p>
      <ul className="space-y-2 text-sm">
        {results.map((result) => (
          <li
            key={result.email}
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <span className="min-w-0">
              <strong className="break-all">{result.email}</strong>
              <span className="block">{result.note}</span>
            </span>
            {result.url && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={`Copy the link for ${result.email}`}
                onClick={() => void copy(result.email, result.url!)}
              >
                {copied === result.email ? "Copied" : "Copy link"}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {links.length > 1 && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            void copy(
              "all",
              links.map((item) => `${item.email}\t${item.url}`).join("\n"),
            )
          }
        >
          {copied === "all" ? "Copied" : "Copy every link"}
        </Button>
      )}
      <p className="text-sm">
        Each link works once, for that address only, and expires after 48 hours.
        Copy them before closing this dialog.
      </p>
    </div>
  );
}
