import { EmailDeliveryForm } from "./email-delivery-form";
import type { getEmailDeliverySettings } from "@/lib/email.functions";
import { useRef, useState, type FormEvent } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { useRouter } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { authClient } from "@/lib/auth-client";
import { addPassword } from "@/lib/auth.functions";
import { DeleteAccount } from "./delete-account";
import { PhotoSettings } from "./photo-settings";
import { AiAppsSection } from "@/components/ai-apps/ai-apps-section";
import { OwnKeyForm } from "@/components/quiz/own-key-form";
import type { AccountSection } from "./account-menu";

type Teacher = {
  id: string;
  name: string;
  email: string;
  photo: string | null;
};
export function AccountDialog({
  open,
  onOpenChange,
  teacher,
  hasPassword,
  passwordAuthEnabled,
  emailSettings,
  canDelete,
  aiAppsEnabled,
  aiEnabled,
  section = "account",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  teacher: Teacher;
  hasPassword: boolean;
  passwordAuthEnabled: boolean;
  emailSettings: Awaited<ReturnType<typeof getEmailDeliverySettings>>;
  canDelete: boolean;
  aiAppsEnabled: boolean;
  aiEnabled: boolean;
  section?: AccountSection;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const router = useRouter();
  const passwordSection = useRef<HTMLFormElement>(null);
  const emailSection = useRef<HTMLDivElement>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const newPassword = String(fields.get("newPassword"));
    if (newPassword !== String(fields.get("confirmPassword"))) {
      setError("Those passwords don’t match yet.");
      return;
    }
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      if (hasPassword) {
        const result = await authClient.changePassword({
          currentPassword: String(fields.get("currentPassword")),
          newPassword,
          revokeOtherSessions: true,
        });
        if (result.error) {
          setError(
            result.error.message || "Your password could not be changed.",
          );
          return;
        }
      } else {
        await addPassword({ data: { password: newPassword } });
      }
      setSaved(true);
      (event.target as HTMLFormElement).reset();
      await router.invalidate();
    } catch {
      setError(
        "Your password could not be saved. Please sign in again and retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!busy) onOpenChange(value);
      }}
    >
      <DialogContent
        className="sm:max-w-lg"
        onOpenAutoFocus={(event) => {
          const target =
            section === "email"
              ? emailSection.current
              : section === "password" && passwordAuthEnabled
                ? passwordSection.current
                : null;
          const field = target?.querySelector<HTMLElement>(
            "input:not(:disabled),button:not(:disabled)",
          );
          if (field) {
            event.preventDefault();
            field.focus();
            target?.scrollIntoView({ block: "nearest" });
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>A space that’s all yours.</DialogTitle>
          <DialogDescription>
            {teacher.name} · {teacher.email}
          </DialogDescription>
        </DialogHeader>
        <div className="dialog-scroll settings-sections">
          <PhotoSettings teacher={teacher} />
          {passwordAuthEnabled && (
            <form onSubmit={submit} ref={passwordSection}>
              <fieldset disabled={busy} className="space-y-4">
                <h3 className="text-sm font-bold">
                  {hasPassword
                    ? "Change your password"
                    : "Add email and password sign-in"}
                </h3>
                {hasPassword && (
                  <div className="space-y-2">
                    <Label htmlFor="current-password">Current password</Label>
                    <Input
                      id="current-password"
                      name="currentPassword"
                      type="password"
                      autoComplete="current-password"
                      required
                    />
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="new-password">New password</Label>
                  <Input
                    id="new-password"
                    name="newPassword"
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={128}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirm-password">Confirm new password</Label>
                  <Input
                    id="confirm-password"
                    name="confirmPassword"
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={128}
                    required
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Use 12–128 characters. Keep your password unique to this
                  account.
                </p>
                <p className="form-error" role="alert">
                  {error}
                </p>
                {saved && (
                  <p
                    className="flex items-center gap-2 text-sm text-green-800"
                    role="status"
                  >
                    <Check size={16} />
                    Password saved.
                  </p>
                )}
                <Button type="submit">
                  {busy && <LoaderCircle size={16} className="animate-spin" />}
                  Save password
                </Button>
              </fieldset>
            </form>
          )}
          {(emailSettings.canManage || !canDelete) && (
            <div ref={emailSection}>
              {emailSettings.canManage ? (
                <EmailDeliveryForm initial={emailSettings} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Email delivery is managed by your installation owner.
                </p>
              )}
            </div>
          )}
          {aiAppsEnabled && <AiAppsSection />}
          {aiEnabled && (
            <section className="space-y-3" aria-label="Your own AI">
              <h3 className="text-sm font-bold">Use your own Claude key</h3>
              <OwnKeyForm teacherId={teacher.id} />
            </section>
          )}
          {canDelete && <DeleteAccount email={teacher.email} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}
