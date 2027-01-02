import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "@tanstack/react-router";
import { LocalDate } from "@/components/local-date";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { preparePhoto } from "@/lib/avatar";
import { CLOSING_DAYS } from "@/lib/organization-policy";
import {
  changeWorkspace,
  type WorkspaceChange,
  type WorkspaceState,
} from "@/lib/workspaces.functions";
import { WorkspaceLogo } from "./workspace-logo";

type Member = { id: string; name: string; email: string; role: string };

/** The workspace itself. Owners change it; everyone else can leave it. */
export function WorkspaceSettings({
  active,
  hosted,
  members,
}: {
  active: NonNullable<WorkspaceState["active"]>;
  hosted: boolean;
  members: Member[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ at: string; text: string } | null>(null);
  const [asking, setAsking] = useState<"transfer" | "leave" | "close" | null>(
    null,
  );
  const [nextOwner, setNextOwner] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const owner = active.role === "owner";
  const kind = active.kind ?? "workspace";
  const candidates = members.filter(({ role }) =>
    ["admin", "teacher"].includes(role),
  );
  const onlyOwner =
    owner && members.filter(({ role }) => role === "owner").length === 1;
  const chosen = candidates.find(({ id }) => id === nextOwner);

  async function save(
    at: string,
    prepare: () => WorkspaceChange | Promise<WorkspaceChange>,
  ) {
    setBusy(true);
    setError(null);
    try {
      const change = await prepare();
      await changeWorkspace({ data: { workspaceId: active.id, change } });
      setAsking(null);
      if (change.type === "leave") {
        router.clearCache();
        await router.navigate({ to: "/" });
      }
      await router.invalidate();
    } catch (cause) {
      setError({
        at,
        text:
          cause instanceof Error
            ? cause.message
            : "That change did not complete. Please try again.",
      });
    } finally {
      setBusy(false);
    }
  }
  const typedName = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    return String(new FormData(event.currentTarget).get("name") ?? "");
  };
  const section = (at: string, title: string, children: ReactNode) => (
    <section
      className="space-y-3 rounded-xl border p-4"
      aria-labelledby={`settings-${at}`}
    >
      <h3 id={`settings-${at}`} className="text-lg font-bold">
        {title}
      </h3>
      {children}
      {error?.at === at && (
        <p role="alert" className="text-sm text-destructive">
          {error.text}
        </p>
      )}
    </section>
  );
  const cancel = (
    <Button
      type="button"
      variant="outline"
      disabled={busy}
      onClick={() => {
        setAsking(null);
        setError(null);
      }}
    >
      Cancel
    </Button>
  );

  return (
    <>
      {owner &&
        section(
          "identity",
          "Name and logo",
          <>
            <form
              key={active.name}
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                const name = typedName(event);
                void save("identity", () => ({ type: "rename", name }));
              }}
            >
              <div className="min-w-0 flex-1 basis-60 space-y-2">
                <Label htmlFor="workspace-new-name">Name</Label>
                <Input
                  id="workspace-new-name"
                  name="name"
                  required
                  maxLength={100}
                  defaultValue={active.name}
                  disabled={busy}
                />
              </div>
              <Button type="submit" variant="outline" disabled={busy}>
                Save name
              </Button>
            </form>
            <div className="flex flex-wrap items-center gap-3">
              <WorkspaceLogo logo={active.logo} size={64} />
              <input
                ref={file}
                type="file"
                aria-label="Choose a logo"
                className="sr-only"
                tabIndex={-1}
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const picture = event.target.files?.[0];
                  event.target.value = "";
                  if (picture)
                    void save("identity", async () => ({
                      type: "logo",
                      logo: await preparePhoto(picture, true),
                    }));
                }}
              />
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => file.current?.click()}
              >
                {active.logo ? "Change logo" : "Add a logo"}
              </Button>
              {active.logo && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    void save("identity", () => ({ type: "logo", logo: null }))
                  }
                >
                  Remove logo
                </Button>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              Members see the logo beside the name. A square picture works best.
            </p>
          </>,
        )}

      {owner &&
        !active.own &&
        section(
          "transfer",
          "Transfer ownership",
          candidates.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Invite a colleague first. Then you can make them the owner.
            </p>
          ) : asking === "transfer" && chosen ? (
            <div className="space-y-3 text-sm">
              <p>
                Make <strong>{chosen.name}</strong> ({chosen.email}) the owner?
                You become an Admin, and only an owner can undo this.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="destructive"
                  disabled={busy}
                  onClick={() =>
                    void save("transfer", () => ({
                      type: "transfer",
                      memberId: chosen.id,
                    }))
                  }
                >
                  Transfer ownership
                </Button>
                {cancel}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1 basis-60 space-y-2">
                <Label htmlFor="next-owner">New owner</Label>
                <Select value={nextOwner} onValueChange={setNextOwner}>
                  <SelectTrigger id="next-owner">
                    <SelectValue placeholder="Choose a colleague" />
                  </SelectTrigger>
                  <SelectContent>
                    {candidates.map((person) => (
                      <SelectItem key={person.id} value={person.id}>
                        {person.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                variant="outline"
                disabled={!chosen}
                onClick={() => setAsking("transfer")}
              >
                Continue
              </Button>
            </div>
          ),
        )}

      {!active.own &&
        section(
          "leave",
          `Leave ${active.name}`,
          onlyOwner ? (
            <p className="text-sm text-muted-foreground">
              You are the only owner. Transfer ownership before you leave
              {active.kind ? `, or close the ${kind}` : ""}.
            </p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {hosted
                  ? "Your private drafts move to your own classroom. "
                  : ""}
                Quizzes you shared and reports of games you hosted here stay,
                and pass to an owner. To take a shared quiz with you, make it
                private first.
              </p>
              {asking === "leave" ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="destructive"
                    disabled={busy}
                    onClick={() =>
                      void save("leave", () => ({ type: "leave" }))
                    }
                  >
                    Leave now
                  </Button>
                  {cancel}
                </div>
              ) : (
                <Button variant="outline" onClick={() => setAsking("leave")}>
                  Leave…
                </Button>
              )}
            </>
          ),
        )}

      {owner &&
        active.kind &&
        section(
          "close",
          `Close this ${kind}`,
          active.closesAt ? (
            <>
              <p className="text-sm">
                It closes on{" "}
                <strong>
                  <LocalDate at={active.closesAt} />
                </strong>
                . Until then everything works, but nobody new can join.
              </p>
              <Button
                disabled={busy}
                onClick={() =>
                  void save("close", () => ({ type: "keep-open" }))
                }
              >
                Keep it open
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                Everyone sees a notice for {CLOSING_DAYS} days, and any owner
                can stop it. After that, its members, reports and activity are
                deleted for good. Everyone’s own quizzes move to their own
                classroom.
              </p>
              {asking === "close" ? (
                <form
                  className="space-y-3"
                  onSubmit={(event) => {
                    const name = typedName(event);
                    void save("close", () => ({ type: "close", name }));
                  }}
                >
                  <Label htmlFor="close-name">
                    Type {active.name} to confirm
                  </Label>
                  <Input
                    id="close-name"
                    name="name"
                    required
                    autoFocus
                    autoComplete="off"
                    disabled={busy}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" variant="destructive" disabled={busy}>
                      Close in {CLOSING_DAYS} days
                    </Button>
                    {cancel}
                  </div>
                </form>
              ) : (
                <Button variant="outline" onClick={() => setAsking("close")}>
                  Close this {kind}…
                </Button>
              )}
            </>
          ),
        )}
    </>
  );
}
