import { useState, type FormEvent } from "react";
import { BadgeCheck, Check, Copy } from "lucide-react";
import { LocalDate } from "@/components/local-date";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  answerJoin,
  changeJoining,
  startJoinLink,
} from "@/lib/organizations.functions";
import type { getWorkspaceManagement } from "@/lib/workspaces.functions";

type Joining = NonNullable<
  Awaited<ReturnType<typeof getWorkspaceManagement>>["joining"]
>;

/** How teachers can join a school or organization without an invitation. */
export function JoiningSettings({
  joining,
  busy,
  act,
  onError,
}: {
  joining: Joining;
  busy: boolean;
  act: (action: () => Promise<unknown>) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState("");
  async function copy(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
    } catch {
      onError("Your browser blocked copying. Select the text and copy it.");
    }
  }
  const { domain } = joining;
  return (
    <>
      <section className="space-y-3">
        <h3 className="text-lg font-bold">Waiting to join</h3>
        {joining.requests.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nobody is waiting.</p>
        ) : (
          joining.requests.map((request) => (
            <div
              key={request.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3"
            >
              <div className="min-w-0">
                <p className="font-bold break-words">{request.name}</p>
                <p className="break-all text-sm text-muted-foreground">
                  {request.email} ·{" "}
                  {request.via === "domain" ? "School email" : "Join link"}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={busy}
                  aria-label={`Approve ${request.name}`}
                  onClick={() =>
                    void act(() =>
                      answerJoin({ data: { id: request.id, approve: true } }),
                    )
                  }
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  aria-label={`Decline ${request.name}`}
                  onClick={() =>
                    void act(() =>
                      answerJoin({ data: { id: request.id, approve: false } }),
                    )
                  }
                >
                  Decline
                </Button>
              </div>
            </div>
          ))
        )}
        <div className="flex items-center gap-3">
          <Switch
            id="approve-joins"
            checked={joining.approveJoins}
            disabled={busy}
            onCheckedChange={(on) =>
              void act(() =>
                changeJoining({ data: { action: "approval", on } }),
              )
            }
          />
          <Label htmlFor="approve-joins">
            An Admin approves each person first
          </Label>
        </div>
        {!joining.approveJoins && (
          <p className="text-sm">
            Anyone with the join link or a school email joins at once as a
            Teacher, and can see the shared library.
          </p>
        )}
      </section>
      <section className="space-y-3 rounded-xl border p-4">
        <h3 className="text-lg font-bold">Join link</h3>
        <p className="text-sm text-muted-foreground">
          {joining.link ? (
            <>
              One link for all your teachers. It works until{" "}
              <LocalDate at={joining.link.expiresAt} />.
            </>
          ) : (
            "Share one link with all your teachers, such as in a staff group chat. It works for 30 days."
          )}
        </p>
        {link && joining.link && (
          <div className="space-y-2">
            <Label htmlFor="join-link">Your join link</Label>
            <Input id="join-link" value={link} readOnly />
            <p className="text-sm">
              Copy it now. For safety, we can’t show it again.
            </p>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {link && joining.link && (
            <Button size="sm" onClick={() => void copy("link", link)}>
              {copied === "link" ? <Check size={15} /> : <Copy size={15} />}
              {copied === "link" ? "Copied" : "Copy link"}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void act(async () => {
                setLink((await startJoinLink()).url);
                setCopied("");
              })
            }
          >
            {joining.link ? "Replace with a new link" : "Create join link"}
          </Button>
          {joining.link && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await changeJoining({ data: { action: "end-link" } });
                  setLink("");
                })
              }
            >
              Turn off link
            </Button>
          )}
        </div>
      </section>
      <section className="space-y-3 rounded-xl border p-4">
        <h3 className="text-lg font-bold">School email</h3>
        {domain?.verifiedAt ? (
          <p className="text-sm">
            <BadgeCheck
              size={17}
              className="mr-1 inline text-primary"
              aria-hidden="true"
            />
            <strong>{domain.domain}</strong> is verified. Teachers with that
            email address can find and join you.
          </p>
        ) : domain ? (
          <div className="space-y-3 text-sm">
            <p>
              Ask whoever manages <strong>{domain.domain}</strong> to add this
              TXT record to its DNS settings, then check it here.
            </p>
            <Label htmlFor="domain-proof">TXT record</Label>
            <Input id="domain-proof" value={domain.proof} readOnly />
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void copy("proof", domain.proof)}
              >
                {copied === "proof" ? "Copied" : "Copy record"}
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  void act(() =>
                    changeJoining({ data: { action: "check-domain" } }),
                  )
                }
              >
                {busy ? "Checking…" : "Check the record"}
              </Button>
            </div>
          </div>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault();
              const value = String(
                new FormData(event.currentTarget).get("domain") ?? "",
              );
              void act(() =>
                changeJoining({ data: { action: "domain", domain: value } }),
              );
            }}
          >
            <p className="text-sm text-muted-foreground">
              Does your school have its own email addresses? Prove the domain is
              yours to get a Verified mark and let those teachers find you.
            </p>
            <Label htmlFor="school-domain">Email domain</Label>
            <Input
              id="school-domain"
              name="domain"
              required
              maxLength={254}
              autoCapitalize="none"
              placeholder="school.example"
              disabled={busy}
            />
            <Button type="submit" size="sm" variant="outline" disabled={busy}>
              Continue
            </Button>
          </form>
        )}
        {domain && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() =>
              void act(() =>
                changeJoining({ data: { action: "remove-domain" } }),
              )
            }
          >
            Remove this domain
          </Button>
        )}
      </section>
    </>
  );
}
