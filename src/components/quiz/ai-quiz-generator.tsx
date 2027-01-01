import { useEffect, useState, type FormEvent } from "react";
import { Sparkles } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { generateQuizDraft, getQuizAiUsage } from "@/lib/quiz-ai.functions";
import {
  extractSourceFiles,
  prepareImageSource,
} from "@/lib/quiz-source-files";
import { claudeModels, readOwnKey, type OwnKey } from "@/lib/own-key";
import type { Quiz } from "@/lib/quiz";
import { OwnKeyForm } from "./own-key-form";

export function AiQuizGenerator({
  onReview,
}: {
  onReview: (quiz: Quiz) => void;
}) {
  const [usage, setUsage] = useState<{
    teacherId: string;
    hosted: boolean;
    used: number;
    limit: number;
    scope: "user" | "workspace";
  } | null>(null);
  const [ownKey, setOwnKey] = useState<OwnKey | null>(null);
  const [sourceText, setSourceText] = useState("");
  const [extractedText, setExtractedText] = useState("");
  const [sourceFileNames, setSourceFileNames] = useState<string[]>([]);
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [audience, setAudience] = useState("");
  const [questionCount, setQuestionCount] = useState("5");
  const [difficulty, setDifficulty] = useState("introductory");
  const [busy, setBusy] = useState(false);
  const [readingFiles, setReadingFiles] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void getQuizAiUsage()
      .then((result) => {
        if (!active) return;
        setUsage(result);
        setOwnKey(readOwnKey(result.teacherId));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const images = await Promise.all(imageFiles.map(prepareImageSource));
      if (
        images.reduce((total, image) => total + image.data.length, 0) >
        4_000_000
      )
        throw new Error(
          "The compressed images are too large. Use fewer or smaller images.",
        );
      const quiz = await generateQuizDraft({
        data: {
          sourceText: combinedSourceText,
          images,
          audience: audience.trim() || "General learners",
          questionCount: Number(questionCount),
          difficulty: difficulty as
            | "introductory"
            | "intermediate"
            | "challenging",
          ...(ownKey ? { ownKey } : {}),
        },
      });
      onReview(quiz);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "AI could not create a draft. Please try again.",
      );
    } finally {
      setBusy(false);
      void getQuizAiUsage()
        .then(setUsage)
        .catch(() => {});
    }
  }

  async function selectFiles(files: FileList | null) {
    if (!files?.length) return;
    const selected = Array.from(files);
    const images = selected.filter((file) => file.type.startsWith("image/"));
    const documents = selected.filter(
      (file) => !file.type.startsWith("image/"),
    );
    if (images.length > 4) {
      setError("Choose up to 4 images at a time.");
      return;
    }
    if (
      selected.reduce((total, file) => total + file.size, 0) >
      20 * 1024 * 1024
    ) {
      setError("The selected files exceed the 20 MB total limit.");
      return;
    }

    setReadingFiles(true);
    setError("");
    try {
      const text = await extractSourceFiles(documents);
      setExtractedText(text);
      setSourceFileNames(documents.map((file) => file.name));
      setImageFiles(images);
    } catch (cause) {
      setExtractedText("");
      setSourceFileNames([]);
      setImageFiles([]);
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not read one of the selected files.",
      );
    } finally {
      setReadingFiles(false);
    }
  }

  const combinedSourceText = [sourceText.trim(), extractedText]
    .filter(Boolean)
    .join("\n\n");
  const sourceWithinLimit = combinedSourceText.length <= 24_000;
  const hasTextSource = combinedSourceText.trim().length >= 40;
  const canGenerate =
    sourceWithinLimit && (hasTextSource || imageFiles.length > 0);
  const dailyLimitReached = Boolean(
    !ownKey && usage && usage.limit > 0 && usage.used >= usage.limit,
  );

  return (
    <form className="space-y-4" onSubmit={generate}>
      <div className="import-format">
        <strong>Turn your lesson material into a draft</strong>
        <p>
          Paste text or attach lesson files. The selected material is sent to{" "}
          {ownKey
            ? "Anthropic, using your own Claude key,"
            : "this installation’s configured AI provider"}{" "}
          and is not saved by Funkwiz. Review every generated question and
          answer before saving.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="ai-source-files">Source files</Label>
        <Input
          id="ai-source-files"
          type="file"
          multiple
          accept=".pdf,.docx,.xlsx,.xls,.csv,.tsv,.txt,.md,.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
          disabled={busy || readingFiles}
          onChange={(event) => {
            void selectFiles(event.target.files);
            event.currentTarget.value = "";
          }}
          aria-describedby="ai-files-help"
        />
        <p id="ai-files-help" className="text-xs text-muted-foreground">
          PDF, Word, Excel, CSV, TSV, text, Markdown, or up to 4 images. Files
          are read in your browser and aren’t stored by Funkwiz.
        </p>
        {readingFiles ? (
          <p className="text-xs text-muted-foreground" role="status">
            Reading files…
          </p>
        ) : sourceFileNames.length || imageFiles.length ? (
          <div className="flex items-start justify-between gap-3 text-xs text-muted-foreground">
            <p className="min-w-0 break-words">
              Ready:{" "}
              {[
                ...sourceFileNames,
                ...imageFiles.map((file) => file.name),
              ].join(", ")}
            </p>
            <button
              type="button"
              className="shrink-0 underline underline-offset-2"
              onClick={() => {
                setExtractedText("");
                setSourceFileNames([]);
                setImageFiles([]);
              }}
            >
              Remove files
            </button>
          </div>
        ) : null}

        <Label htmlFor="ai-source-text">Add or edit source text</Label>
        <Textarea
          id="ai-source-text"
          className="min-h-40"
          placeholder="Paste notes or add context to the selected files…"
          value={sourceText}
          maxLength={24_000}
          onChange={(event) => setSourceText(event.target.value)}
          aria-describedby="ai-source-help"
        />
        <p id="ai-source-help" className="text-xs text-muted-foreground">
          Add at least 40 characters of text, or attach an image. Extracted file
          text also counts. Use material you have permission to share with the
          configured AI provider; avoid learner personal information.
          <span className="ml-2 tabular-nums">
            {combinedSourceText.length.toLocaleString()} / 24,000
          </span>
        </p>
        {!sourceWithinLimit ? (
          <p className="form-error" role="alert">
            Combined source text is over the 24,000 character limit. Remove
            content or select shorter files.
          </p>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-2 sm:col-span-1">
          <Label htmlFor="ai-audience">Audience / level</Label>
          <Input
            id="ai-audience"
            placeholder="e.g. ages 11–13"
            value={audience}
            maxLength={120}
            onChange={(event) => setAudience(event.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="ai-question-count">Questions</Label>
          <Select value={questionCount} onValueChange={setQuestionCount}>
            <SelectTrigger id="ai-question-count">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[5, 10, 15, 20].map((count) => (
                <SelectItem key={count} value={String(count)}>
                  {count} questions
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="ai-difficulty">Difficulty</Label>
          <Select value={difficulty} onValueChange={setDifficulty}>
            <SelectTrigger id="ai-difficulty">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="introductory">Introductory</SelectItem>
              <SelectItem value="intermediate">Intermediate</SelectItem>
              <SelectItem value="challenging">Challenging</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <p className="form-error" role="alert">
        {error}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <p className="text-xs text-muted-foreground">
          {ownKey
            ? `Using your own Claude key with ${claudeModels.find(({ id }) => id === ownKey.model)?.name}. Anthropic charges your account.`
            : usage?.hosted
              ? "Funkwiz’s own AI is free for you to use."
              : "AI use may incur Cloudflare or upstream provider charges on the account configured by the installation operator."}
          {usage && !ownKey ? (
            <>
              {" "}
              {usage.used} generation{usage.used === 1 ? "" : "s"} used today
              {usage.limit > 0 ? ` · ${usage.limit} per ${usage.scope}` : ""}.
              {usage.limit > 0 ? " Resets at midnight UTC." : ""}
            </>
          ) : null}
        </p>
        <Button
          type="submit"
          disabled={busy || readingFiles || !canGenerate || dailyLimitReached}
        >
          <Sparkles size={16} />
          {busy
            ? "Creating draft…"
            : dailyLimitReached
              ? "Daily limit reached"
              : "Generate quiz draft"}
        </Button>
      </div>
      {usage ? (
        <details className="text-sm">
          <summary className="cursor-pointer font-bold">
            {ownKey ? "Your Claude key" : "Use your own Claude key instead"}
          </summary>
          <div className="pt-3">
            <OwnKeyForm teacherId={usage.teacherId} onChange={setOwnKey} />
          </div>
        </details>
      ) : null}
      <p className="sr-only" aria-live="polite" role="status">
        {busy ? "Generating quiz draft from your source material." : ""}
      </p>
    </form>
  );
}
