import { useState, type FormEvent } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteAccount } from "@/lib/auth.functions";
import { signOutTeacher } from "@/lib/sign-out";

/** Clears the leftover cookie; the sessions themselves are already deleted. */
const leave = () =>
  signOutTeacher().catch(() => window.location.replace("/login"));

export function DeleteAccount({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [signInAgain, setSignInAgain] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const typed = String(new FormData(event.currentTarget).get("email"));
    setBusy(true);
    setError("");
    try {
      const result = await deleteAccount({ data: { email: typed } });
      if (result.status === "deleted") {
        await leave();
        return;
      }
      setSignInAgain(result.status === "sign-in-again");
      if (result.status === "blocked")
        setError(
          result.reason === "open-game"
            ? `Finish or close “${result.title}” before deleting your account.`
            : `Other people use “${result.title}” and you are its only owner. Make someone else an owner, or remove the other members, first.`,
        );
      else
        setError(
          result.status === "sign-in-again"
            ? "For your safety, sign in again and then delete your account within an hour."
            : "That doesn’t match your account’s email address.",
        );
    } catch {
      setError("Your account was not deleted. Please try again.");
    }
    setBusy(false);
  }
  return (
    <section className="space-y-3 border-t pt-5" aria-label="Delete account">
      <h3 className="text-sm font-bold">Delete your account</h3>
      <p className="text-sm text-muted-foreground">
        This permanently deletes your account, drafts, and any workspace only
        you use. Quizzes you shared and game reports from other people’s
        workspaces stay there and pass to an owner. Download anything you want
        to keep first.
      </p>
      {open ? (
        <form onSubmit={submit}>
          <fieldset disabled={busy} className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="delete-email">Type {email} to confirm</Label>
              <Input
                id="delete-email"
                name="email"
                type="email"
                autoComplete="off"
                autoFocus
                required
              />
            </div>
            <p className="form-error" role="alert">
              {error}
            </p>
            <div className="flex flex-wrap gap-2">
              {signInAgain ? (
                <Button type="button" onClick={() => void leave()}>
                  Sign in again
                </Button>
              ) : (
                <Button type="submit" variant="destructive">
                  {busy && <LoaderCircle size={16} className="animate-spin" />}
                  Delete my account forever
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setOpen(false);
                  setError("");
                  setSignInAgain(false);
                }}
              >
                Keep my account
              </Button>
            </div>
          </fieldset>
        </form>
      ) : (
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          Delete my account…
        </Button>
      )}
    </section>
  );
}
