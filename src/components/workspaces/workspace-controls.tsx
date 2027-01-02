import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useRouter } from "@tanstack/react-router";
import {
  BadgeCheck,
  LoaderCircle,
  Plus,
  Settings2,
  Users,
  Zap,
} from "lucide-react";
import { LocalDate } from "@/components/local-date";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { canManageMembers } from "@/lib/workspace-policy";
import {
  createWorkspace,
  movePersonalLibrary,
  selectWorkspace,
  type WorkspaceState,
} from "@/lib/workspaces.functions";
import { joinByEmail } from "@/lib/organizations.functions";
import { WorkspaceLogo } from "./workspace-logo";
import { roleLabel } from "./role-label";

export function WorkspaceControls({
  state,
  managing = false,
}: {
  state: WorkspaceState;
  /** The management page doesn't need a link to itself. */
  managing?: boolean;
}) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [moving, setMoving] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
          : "That change did not complete. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "");
    await act(async () => {
      await createWorkspace({ data: { name } });
      setCreating(false);
    });
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <WorkspaceLogo logo={state.active?.logo ?? null} size={28} />
      {state.memberships.length > 0 && (
        <Select
          value={state.active?.id ?? ""}
          disabled={busy}
          onValueChange={(id) => void act(() => selectWorkspace({ data: id }))}
        >
          <SelectTrigger aria-label="Active workspace" className="w-44 sm:w-56">
            <SelectValue placeholder="Choose a workspace" />
          </SelectTrigger>
          <SelectContent>
            {state.memberships.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {state.active && (
        <span className="rounded-full bg-secondary px-2.5 py-1 text-xs font-bold">
          {roleLabel(state.active.role)}
        </span>
      )}
      {state.active?.domain && (
        <span
          className="inline-flex items-center gap-1 text-xs font-bold text-primary"
          title={`Proved it owns ${state.active.domain}`}
        >
          <BadgeCheck size={15} aria-hidden="true" /> Verified
        </span>
      )}
      {state.canCreate && state.hosted && (
        <Button size="sm" variant="outline" asChild>
          <Link to="/new-organization">
            <Plus size={15} /> Add a school or organization
          </Link>
        </Button>
      )}
      {state.canCreate && !state.hosted && (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => setCreating(true)}
        >
          <Plus size={15} /> New workspace
        </Button>
      )}
      {state.active && !managing && (
        <Button size="sm" variant="outline" asChild>
          <Link to="/workspace">
            <Settings2 size={15} />{" "}
            {canManageMembers(state.active.role)
              ? "Manage workspace"
              : "Workspace details"}
          </Link>
        </Button>
      )}
      {state.joinRequests > 0 && (
        <Link
          to="/workspace"
          search={{ tab: "joining" }}
          className="rounded-full bg-accent px-2.5 py-1 text-xs font-bold text-accent-foreground"
        >
          {state.joinRequests} waiting to join
        </Link>
      )}
      {state.active?.role === "owner" &&
        state.legacyQuizzes + state.legacyReports > 0 && (
          <Button size="sm" variant="secondary" onClick={() => setMoving(true)}>
            Move Personal library
          </Button>
        )}
      {busy && (
        <LoaderCircle
          className="animate-spin"
          size={16}
          aria-label="Updating workspace"
        />
      )}
      {error && (
        <p role="alert" className="w-full text-sm text-destructive">
          {error}
        </p>
      )}
      {state.active?.closesAt && (
        <p className="flex w-full flex-wrap items-center gap-x-2 rounded-xl bg-accent px-3 py-2 text-sm text-accent-foreground">
          <strong>
            {state.active.name} closes on{" "}
            <LocalDate at={state.active.closesAt} />.
          </strong>
          <span>
            Download any reports you need before then. Your own quizzes will
            move to your classroom.
          </span>
        </p>
      )}
      {state.paused.length > 0 && (
        <p className="w-full text-sm">
          Your access to{" "}
          <strong>{state.paused.map(({ name }) => name).join(", ")}</strong> is
          paused. Ask an Admin there to let you back in.
        </p>
      )}
      {state.suggested && (
        <p className="flex w-full flex-wrap items-center gap-2 text-sm">
          {state.suggested.standing === "pending" ? (
            <span role="status">
              You’ve asked to join <strong>{state.suggested.name}</strong>. An
              Admin will answer.
            </span>
          ) : (
            <>
              <span>
                <strong>{state.suggested.name}</strong> uses your email domain.
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => void act(() => joinByEmail())}
              >
                Join them
              </Button>
            </>
          )}
        </p>
      )}
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>A space for good questions</DialogTitle>
            <DialogDescription>
              Create a workspace for a department, team or club. Your quiz
              drafts stay private until you share them.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={create} className="space-y-4">
            <Label htmlFor="workspace-name">Workspace name</Label>
            <Input
              id="workspace-name"
              name="name"
              required
              maxLength={100}
              placeholder="The science crew"
              disabled={busy}
            />
            <Button disabled={busy} type="submit">
              {busy ? "Creating…" : "Create workspace"}
            </Button>
          </form>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={moving} onOpenChange={setMoving}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Bring your existing work along</DialogTitle>
            <DialogDescription>
              Move {state.legacyQuizzes} quizzes and {state.legacyReports} game
              records into {state.active?.name}. IDs and results are preserved.
              Drafts stay private; workspace Admins can view the reports.
            </DialogDescription>
          </DialogHeader>
          <div className="dialog-scroll space-y-4">
            <p className="text-sm">
              Keep a backup and finish any active Personal games first. This
              moves your library; it does not make a second copy.
            </p>
            {state.activeLegacyGames.length > 0 && (
              <div className="rounded-xl border p-3 text-sm">
                <p className="mb-2 font-bold">
                  Finish these Personal games first:
                </p>
                {state.activeLegacyGames.map((game) => (
                  <Link
                    key={game.code}
                    className="block underline"
                    to="/host/$code"
                    params={{ code: game.code }}
                  >
                    {game.title}
                  </Link>
                ))}
              </div>
            )}
            <div className="flex items-center gap-3">
              <Switch
                id="confirm-library-move"
                checked={confirmed}
                onCheckedChange={setConfirmed}
              />
              <Label htmlFor="confirm-library-move">
                I have a backup and want to move this work
              </Label>
            </div>
            <Button
              disabled={busy || !confirmed}
              onClick={() =>
                void act(async () => {
                  await movePersonalLibrary({ data: { confirmed: true } });
                  setMoving(false);
                })
              }
            >
              Move library to this workspace
            </Button>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function SchoolWelcome({
  state,
  name,
  accountMenu,
}: {
  state: WorkspaceState;
  name: string;
  accountMenu: ReactNode;
}) {
  return (
    <main className="min-h-dvh bg-background px-4 py-10 sm:px-8">
      <div className="mx-auto max-w-3xl space-y-8">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-2xl font-bold text-primary">
            <Zap fill="currentColor" /> funkwiz.
          </span>
          {accountMenu}
        </div>
        <section className="rounded-3xl border bg-secondary/30 p-6 sm:p-10 reveal-in">
          <span className="mb-4 inline-flex rounded-full bg-secondary p-3">
            <Users size={28} />
          </span>
          <p className="eyebrow">YOUR SCHOOL. YOUR PEOPLE.</p>
          <h1 className="mb-3 text-4xl">Make room for more “aha!” moments.</h1>
          <p className="mb-6 text-muted-foreground">
            Welcome, {name}.{" "}
            {state.canCreate
              ? "Create a space for your team or choose one you already belong to."
              : state.memberships.length
                ? "Choose your workspace to find your questions and classroom games."
                : "Open your private invitation link to join a workspace, or ask your school owner for an invitation."}
          </p>
          <WorkspaceControls state={state} />
        </section>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border p-5">
            <h2 className="mb-2 text-xl">Private until you share</h2>
            <p className="text-sm text-muted-foreground">
              Your drafts are yours. Share selected quizzes with colleagues when
              they’re ready.
            </p>
          </div>
          <div className="rounded-2xl border p-5">
            <h2 className="mb-2 text-xl">A clear view for your team</h2>
            <p className="text-sm text-muted-foreground">
              Workspace Admins and Owners can review all reports in their
              workspace. Students still join games without accounts.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
