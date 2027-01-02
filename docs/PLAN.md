# Funkwiz roadmap

[Documentation index](README.md) · [Project overview](../README.md)

## Product scope

One teacher hosts classroom quizzes for students who join using a code and
nickname. Each installation owns its teacher configuration and database.
Opt-in School mode supports invited teachers and scoped workspaces for a
school/team operating its own installation. Personal mode remains the default
for individual deployments. A separate Hosted mode supports Google, GitHub and
confirmed email/password signup, and creates an isolated Free tenant and owner workspace for each new account.
Individual deployments keep their setup-code and password authentication.

Hosted signup requires operator-configured OAuth credentials or email delivery. Billing,
paid-plan entitlements and SaaS operations are not implemented. See
[future features](FUTURE_FEATURES.md) for the next collaboration improvements.

School quizzes start as private drafts and are shared explicitly. Workspace
Owners/Admins can view all reports in their workspace, with unasked question
content omitted from other hosts’ reports. Shared quizzes are copied into a
colleague’s own draft for editing. See [the workspace guide](WORKSPACES.md).

## Implemented

- Quiz authoring, validated JSON imports, examples and account-backed storage.
- Source-grounded AI quiz drafts from pasted text, common documents,
  spreadsheets and images via Workers AI or AI Gateway, orchestrated by TanStack
  AI with schema validation and teacher review before saving.
- AI drafts with a teacher's own Claude key, kept in their browser.
- A connector for Claude, ChatGPT and other AI apps to read, create and edit a
  teacher's own quizzes ([AI apps](AI_APPS.md)).
- Daily AI request counts per teacher/workspace, with an operator-configurable
  quota and no source-content retention.
- Global/per-question timing, three visibility modes, and manual/automatic progression.
- Live games, QR invitations, reconnects, server timers, answer reveal and reports.
- Teacher authentication, private-code/email recovery and optional Google sign-in.
- Configurable Resend, Cloudflare Email and SMTP delivery with React Email templates.
- Branded PDF/CSV/JSON exports, light/dark/system appearance, accessible controls.
- Original calming music, timer ticks, reveal cues and independent audio controls.
- Server-rendered social metadata and branded cards that exclude private content.
- MIT licensing, public repository documentation and guided Cloudflare deployment.
- Opt-in School membership, expiring invitations, scoped roles, private sharing,
  Admin reports, explicit Personal-library migration and host-access revocation.
- Private deployment configuration, isolated build output and target guards that
  keep operator account/resource details out of the public template.
- Hosted signup (Google, GitHub, confirmed email/password) with automatic per-account tenant/workspace
  provisioning, separate from Personal and School installation modes.
- Hosted schools and organizations: instant creation within limits, join links,
  verified email domains, join requests and inviting several people at once.
- Workspace ownership: names and logos, pausing and leaving, handing over shared
  work, one-step ownership transfer, and closing a hosted school after 14 days.
- Adoption/contribution guides, documentation index and glossary, teacher/student
  guides, operations reference and a separate future-feature discussion.

## Next work

- Add browser regression automation to CI, including School and capacity fixtures.
  Current CI covers library/Worker checks, typecheck, build and publishing hygiene;
  local browser verification is recorded in [implementation notes](SCHOOL_MODE_IMPLEMENTATION.md).
- Verify the full deploy-button flow after the public repository is available.
  Local dry runs cannot exercise account provisioning, real inbox delivery or
  external social crawlers.
- Add CSV question imports with the same validation/review flow as JSON.
- Pilot the AI draft flow across configured Workers AI and AI Gateway accounts;
  confirm model availability, output quality and usage behavior in deployed and
  local environments.
- Configure OAuth and email secrets for the public hosted deployment, then add
  hosted plan entitlements and per-tenant quota overrides; the current AI daily
  quota is an operator-level installation setting.
- Keep the hosted provider layer extensible: consider OpenAI API and Anthropic
  API models through AI Gateway after the Workers AI pilot, with a model allowlist
  and per-tenant usage limits. ChatGPT/Claude app subscriptions are not API keys.
- Pilot uploaded source parsing, image-capable model configuration and source
  privacy. Add scanned-PDF OCR after choosing an extraction service and privacy
  model. Video input is out of scope for this plan.
- Add per-tenant usage limits and hosted operations while preserving the
  self-hosted deployment path. Enforce quotas in Funkwiz even when a shared
  Workers AI account pays usage.
- Update the email-preview/schema tooling when upstream dependencies resolve the
  moderate esbuild, glob and minimatch advisories noted in the publishing guide.

## Behavior to preserve

Question visibility can change between questions. Manual progression has no
cooldown; automatic progression uses the configured cooldown. Every question has
its own duration, with a common-duration action available during authoring.
Correctness stays hidden until reveal. Student answers lock on first submission.

Use existing shadcn/ui primitives and Tailwind tokens. Maintain keyboard access,
reduced motion, fixed printable/report colors and independent music/effect controls.
Preserve legacy browser-storage keys so existing drafts and preferences survive
branding changes.

## Known limitations

- Production capacity needs verification on the operator's own account and network;
  local tests exercise a 150-student connection and answer burst.
- Optional email and Google sign-in require operator-owned credentials and setup.
- The build emits upstream font/PDF and CSS source-map warnings but produces bundles.
- Cloudflare deployment, production database provisioning and external social
  preview verification require an operator's Cloudflare account and public URL.
