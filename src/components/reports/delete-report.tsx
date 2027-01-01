import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { LoaderCircle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { deleteGameReport } from "@/lib/live/reports.functions";
import { useHydrated } from "@/lib/use-hydrated";

export function DeleteReport({ id, title }: { id: string; title: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const hydrated = useHydrated();
  async function remove() {
    setBusy(true);
    setError("");
    try {
      await deleteGameReport({ data: id });
      await navigate({ to: "/games", replace: true });
    } catch {
      setError("The report could not be deleted. Please try again.");
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (busy) return;
        setOpen(value);
        setError("");
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" disabled={!hydrated}>
          <Trash2 size={16} />
          Delete report
        </Button>
      </DialogTrigger>
      <DialogContent role="alertdialog" className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete this report?</DialogTitle>
          <DialogDescription>
            The results for “{title}”, including every nickname and answer, will
            be permanently deleted for everyone. Your quiz and any files already
            downloaded are not affected.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <DialogFooter className="gap-3">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => setOpen(false)}
          >
            Keep report
          </Button>
          <Button variant="destructive" disabled={busy} onClick={remove}>
            {busy && <LoaderCircle size={16} className="animate-spin" />}
            Delete forever
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
