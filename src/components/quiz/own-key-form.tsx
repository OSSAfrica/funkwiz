import { useEffect, useId, useState } from "react";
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
import {
  claudeModels,
  forgetOwnKey,
  ownKeySchema,
  readOwnKey,
  saveOwnKey,
  type OwnKey,
} from "@/lib/own-key";

/** Not a form element, because it also appears beside the AI draft form. */
export function OwnKeyForm({
  teacherId,
  onChange,
}: {
  teacherId: string;
  onChange?: (own: OwnKey | null) => void;
}) {
  const id = useId();
  const [own, setOwn] = useState<OwnKey | null>(null);
  const [model, setModel] = useState<OwnKey["model"]>(claudeModels[0].id);
  const [key, setKey] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    const saved = readOwnKey(teacherId);
    setOwn(saved);
    if (saved) setModel(saved.model);
  }, [teacherId]);

  function use(next: { model: OwnKey["model"]; key: string }) {
    const read = ownKeySchema.safeParse({ ...next, key: next.key.trim() });
    if (!read.success) {
      setNote(
        "That doesn’t look like a Claude key. It starts with sk-ant-. Copy all of it and try again.",
      );
      return;
    }
    if (!saveOwnKey(teacherId, read.data)) {
      setNote(
        "This browser won’t keep the key. Allow site storage and try again.",
      );
      return;
    }
    setKey("");
    setNote("");
    setOwn(read.data);
    onChange?.(read.data);
  }

  function chooseModel(value: string) {
    const next = value as OwnKey["model"];
    setModel(next);
    if (own) use({ model: next, key: own.key });
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Anthropic then charges you for the drafts you create, and Funkwiz’s
        daily AI limit doesn’t apply. This is separate from a Claude
        subscription. The key stays in this browser. It’s sent through our
        server to Anthropic with each draft, and we never save it. Signing out
        removes it. It’s safest to make a key only for Funkwiz, with a spending
        limit.
      </p>
      <div className="space-y-2">
        <Label htmlFor={`${id}-model`}>Claude model</Label>
        <Select value={model} onValueChange={chooseModel}>
          <SelectTrigger id={`${id}-model`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {claudeModels.map(({ id: value, name, about }) => (
              <SelectItem key={value} value={value}>
                {name} · {about}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {own ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm" role="status">
            Using your Claude key ending in{" "}
            <span className="font-mono">{own.key.slice(-4)}</span>.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              forgetOwnKey();
              setOwn(null);
              onChange?.(null);
            }}
          >
            Remove key
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <Label htmlFor={`${id}-key`}>Claude key</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id={`${id}-key`}
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="sk-ant-…"
              value={key}
              onChange={(event) => setKey(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                use({ model, key });
              }}
            />
            <Button
              type="button"
              disabled={!key.trim()}
              onClick={() => use({ model, key })}
            >
              Use this key
            </Button>
          </div>
          <a
            className="inline-block text-xs underline underline-offset-2"
            href="https://platform.claude.com/settings/keys"
            target="_blank"
            rel="noreferrer"
          >
            Get a key from Anthropic
          </a>
        </div>
      )}
      <p className="form-error" role="alert">
        {note}
      </p>
    </div>
  );
}
