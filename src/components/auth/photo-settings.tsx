import { useRef, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { PersonAvatar } from "@/components/person-avatar";
import { Button } from "@/components/ui/button";
import { preparePhoto } from "@/lib/avatar";
import { saveTeacherPhoto } from "@/lib/avatar.functions";

export function PhotoSettings({
  teacher,
}: {
  teacher: { id: string; photo: string | null };
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  async function save(file: File | null) {
    setBusy(true);
    setError("");
    try {
      await saveTeacherPhoto({ data: file ? await preparePhoto(file) : null });
      await router.invalidate();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Your picture could not be saved. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-labelledby="photo-heading" className="mb-6">
      <h3 id="photo-heading" className="text-sm font-bold">
        Your picture
      </h3>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <PersonAvatar seed={teacher.id} photo={teacher.photo} size={64} />
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            aria-label="Choose your picture"
            className="sr-only"
            tabIndex={-1}
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void save(file);
            }}
          />
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            {busy
              ? "Saving…"
              : teacher.photo
                ? "Change picture"
                : "Use my own picture"}
          </Button>
          {teacher.photo && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => void save(null)}
            >
              Remove picture
            </Button>
          )}
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        We draw an avatar for you unless you add a picture. Workspace
        administrators can see it; students can’t.
      </p>
      <p className="form-error" role="alert">
        {error}
      </p>
    </section>
  );
}
