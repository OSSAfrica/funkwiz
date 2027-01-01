# Question imports and quiz exports

[Documentation index](README.md) · [Teacher guide](TEACHER_GUIDE.md)

Funkwiz currently imports **one quiz as JSON**. You can also provide lesson
material as pasted text or supported files to create an editable AI draft. You
can prepare a quiz question set in another tool, but it must match the format
below and be reviewed before saving.

## Format

```json
{
  "title": "A little space adventure",
  "description": "A quick trip around our solar system.",
  "questions": [
    {
      "prompt": "Which planet is known as the Red Planet?",
      "answers": ["Venus", "Mars", "Jupiter", "Saturn"],
      "correctIndex": 1,
      "duration": 20
    }
  ]
}
```

`correctIndex` counts from **zero**: `0` is the first choice, `1` the second, `2`
the third and `3` the fourth. In the example, the correct answer is **Mars**.

| Field          | Required     | Rules                                                                                                                                                                    |
| -------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `title`        | Yes          | A nonempty string, at most 120 characters.                                                                                                                               |
| `description`  | No           | A string; text beyond 500 characters is truncated.                                                                                                                       |
| `cover`        | No           | `space`, `nature`, `world`, `confetti`, `science`, `numbers`, `stories`, `music`, `art`, `sport`, `history` or `ocean`; missing/unknown values are matched to the title. |
| `questions`    | Yes          | An array of 1–100 question objects.                                                                                                                                      |
| `prompt`       | Per question | A nonempty string, at most 1,000 characters.                                                                                                                             |
| `answers`      | Per question | Exactly four nonempty strings, each at most 240 characters.                                                                                                              |
| `correctIndex` | Per question | A whole number from `0` to `3`.                                                                                                                                          |
| `duration`     | No           | A whole number of seconds from `5` to `300`; defaults to `20`.                                                                                                           |

Titles, prompts and answers have surrounding whitespace removed. Length checks
apply to the supplied strings before trimming. Import text is limited to 500,000
characters, displayed in the app as a 500 KB limit. Uploaded files also have a
500,000-byte limit. For multibyte text these are different measures; keep
comfortably below both limits.

Download or copy the [two-question example](quiz-import-example.json) as a starting
point. IDs and timestamps are not required: importing creates fresh quiz/question
IDs and a new account draft rather than overwriting an existing quiz.

## Generate a draft from source material

Open **Import → Create with AI** and paste at least 40 characters of source
material or attach one or more files. Supported sources are PDF, DOCX, XLSX, XLS,
CSV, TSV, TXT, Markdown and up to four images. Extracted text is limited to
24,000 characters. Files are limited to 10 MB each and 20 MB total; PDFs are
limited to 50 pages. Images are compressed before sending. Choose the audience,
question count and difficulty, then select **Generate quiz draft**. Video files
are not accepted.

Funkwiz extracts document text in the browser. The selected text and images are
sent to the AI provider configured for this installation and are not stored by
Funkwiz. Scanned PDFs need selectable text; OCR is not built in. The model returns a structured draft which
Funkwiz validates against the quiz rules. The quiz opens in the editor; review
every question and correct answer before saving. The model is instructed to use
only supported facts in the source, but teachers remain responsible for checking
the generated material.

Operators can use Workers AI directly or configure an AI Gateway model. The
installation operator's Cloudflare account pays for Workers AI use; with AI
Gateway BYOK, the upstream provider account pays for model use. See the
[deployment guide](DEPLOY.md#ai-quiz-generation) for configuration and local
development billing notes.

### Use your own Claude key

Teachers can open **Use your own Claude key** under **Create with AI**, or in
Account settings, and paste a key from the
[Claude Console](https://platform.claude.com/settings/keys). Drafts are then
written by the Claude model they choose, billed to them by Anthropic, and don't
count toward the installation's AI limits. Each teacher can create up to 200 a day
this way. A Claude subscription is separate and doesn't pay for a key's use.

The key is kept in that browser only. It is sent to this Funkwiz server with each
draft and on to Anthropic, and is never saved or logged. Signing out removes it,
and a different teacher signing in on the same browser can't use it. Setting
`QUIZ_AI_ENABLED` to `false` turns this off too.

## Use an external AI tool

Open **Import → AI prompt** and choose **Copy AI prompt**. The prompt includes the
same sample JSON and validation rules as the import form. Replace its bracketed
instructions with your topic, learner level, question count, language and timing.

Paste it into your preferred AI tool. You can attach a document in that tool or
paste readable source text. The prompt requests one JSON object; bring its response
back to **Import JSON**, then review every question and correct answer before
saving. This external prompt workflow sends nothing to an AI provider from Funkwiz.
If clipboard access is unavailable, the app selects the prompt so you can copy it.

[![Import dialog with an AI prompt tab, copy button and the ready-to-use prompt with example JSON.](screenshots/ai-import.jpg)](screenshots/ai-import.jpg)

## Import and review

1. Sign in and open **Import** from the teacher library.
2. Paste JSON or upload a JSON file containing one quiz object.
3. Review validation errors and correct the source if needed.
4. Review the questions in the editor, including every correct-answer selection.
5. Save the quiz to your teacher account, then use **Practice** before class.

Pasting into the import dialog is not the same as saving a quiz. Invalid data is
rejected. Valid imports still need a human check for factual accuracy and suitable
wording. There is one correct choice per question; multi-select and free-text
answers are not supported yet.

## Export and reuse

The export action on a library quiz downloads quiz JSON. Import it on another
installation to create a new quiz there. The import deliberately assigns fresh IDs.
It does not transfer your account, live rooms or reports.

Report JSON from **Download report** has a different structure and is not accepted
as a question import. Keep quiz backups separate from learner-result exports.

## Common errors

| Error                         | Check                                                                                                     |
| ----------------------------- | --------------------------------------------------------------------------------------------------------- |
| JSON cannot be read           | Use double quotes, remove trailing commas and include only the JSON object, without Markdown code fences. |
| Incorrect number of questions | Provide 1–100 items in `questions`.                                                                       |
| Incorrect answer count        | Provide exactly four strings in `answers`, even if only two choices seem necessary.                       |
| Wrong `correctIndex`          | Use a number from 0 to 3, not the answer text or a one-based position.                                    |
| Invalid duration              | Use integer seconds, such as `30`, rather than `"30s"`, decimals or milliseconds.                         |
| Import too large              | Split the material into smaller quizzes and shorten long text.                                            |

Source of truth: [`src/lib/quiz.ts`](../src/lib/quiz.ts) and
[`src/lib/quiz-storage.ts`](../src/lib/quiz-storage.ts).
