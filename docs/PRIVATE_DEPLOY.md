# Deploy your own instance without publishing account details

[Documentation index](README.md) · [Project overview](../README.md)

The tracked `wrangler.jsonc` remains a generic open-source template. Personal
production configuration, resource IDs, secrets, logs and build output belong in
the Git-ignored `.deploy/` directory. The deploy button continues to provision a
separate installation for each person using the public template.

For multiple installations, set `FUNKWIZ_DEPLOY_DIR` to a directory beneath
`.deploy/` (for example `.deploy/official-hosted`). This keeps each target,
secret set and build output separate. The default remains `.deploy/`.

## Private target

Authenticate using `bunx wrangler login`. Create a D1 database in your intended
Cloudflare account, then create `.deploy/target.json` with your own values:

```json
{
  "accountId": "YOUR_32_CHARACTER_ACCOUNT_ID",
  "databaseId": "YOUR_D1_DATABASE_UUID",
  "databaseName": "your-database-name",
  "workerName": "your-worker-name",
  "origin": "https://your-worker.your-subdomain.workers.dev",
  "teacherEmail": "you@example.com"
}
```

For a Cloudflare-managed Worker custom domain, include a `customDomain` field
matching the origin hostname, for example `"customDomain": "quiz.example.com"`.
The private deploy creates the custom domain and DNS binding through Wrangler;
the zone must belong to the configured Cloudflare account.

Never force-add this directory to Git. Do not paste the generated secrets into an
issue, pull request or chat. A custom domain can be used after it is configured
for your Worker; its HTTPS origin must match the target and authentication settings.

## Build and deploy

```sh
bun run deploy:private:dry-run
bun run deploy:private
```

Both commands generate `wrangler.json` in the selected deployment directory from
the current public template, substituting your private target. They build into
that directory's `dist/`, leaving the public `dist/` separate. The first run
creates `secrets.json` containing
the teacher email, app origin and two independent random secrets. Existing secrets
are preserved, and a target/settings mismatch stops the command for review.
If a public template supplies a variable with the same name as a private secret,
the private secret takes precedence; the generated configuration omits that
plain-text default to avoid conflicting bindings.
The directory and configuration files receive restricted filesystem permissions.

The dry run performs local packaging checks only. The deploy command applies
pending migrations to your D1 binding and uploads the Worker with its secrets
using Wrangler's `--secrets-file` option. Credentials are read from the ignored
JSON file and never placed in command arguments. Optional secrets can be added to
that file as documented in [authentication setup](AUTH.md); omitted existing
secrets are preserved by Wrangler. Runtime variables configured in the dashboard
are preserved by the private configuration's `keep_vars` setting.

Build-target validation compares the account, Worker and D1 identifiers before
any remote migration or upload. Public deployment commands explicitly use the
public build and refuse a mismatched/private build, so Wrangler's last-build
redirect cannot silently choose your personal installation.

For opt-in School mode, add `"FUNKWIZ_MODE": "school"` to the ignored secrets file
and use the same private deployment command. It applies migrations before uploading
the new code/settings. Follow [workspace setup and migration](WORKSPACES.md);
existing libraries are not moved or shared automatically.

## First teacher account

Open your deployed `/login`, choose **Set up teacher account** in Personal mode or **Set up first administrator**
in School mode, and use the email
from your private target with your own password. Read the production setup code
in your own terminal:

```sh
bun run setup:code --production
```

For a non-default deployment directory, pass the same `FUNKWIZ_DEPLOY_DIR` value
to the setup command.

Store this code in a password manager. It also enables password recovery and is
different from your local development code. No local accounts, quizzes or reports
are uploaded by deployment; import quiz JSON through the teacher interface as needed.
Google and email remain optional and require separate configuration.

## Enable hosted SaaS signup

The public `funkwiz.ossafrica.org` deployment starts in owner-only Personal mode.
To enable hosted signup, create a Google OAuth web client and a GitHub OAuth app
with these redirect URIs:

```text
https://funkwiz.ossafrica.org/api/auth/callback/google
https://funkwiz.ossafrica.org/api/auth/callback/github
```

Add these to the ignored `.deploy/official-hosted/secrets.json`:

- `FUNKWIZ_MODE` set to `hosted`
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`
- `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`
- `AUTH_EMAIL_FROM` and an email provider's settings for email/password accounts.
  For Cloudflare Email, set `AUTH_EMAIL_PROVIDER` to `cloudflare` and use a sender
  on a domain with Email Sending enabled; the deploy script adds the `EMAIL`
  binding. For Resend, set `RESEND_API_KEY`

- `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` from a Cloudflare Turnstile
  widget for this domain, to block automated signups and recovery requests
- `LEGAL_OPERATOR_NAME` and `LEGAL_CONTACT_EMAIL`

Review `/privacy` and `/terms` before setting the last two. Until both are set,
those pages are marked as drafts and the sign-in page does not link to them.

A sign-in method without its settings stays hidden. Then deploy that target:

```sh
FUNKWIZ_DEPLOY_DIR=.deploy/official-hosted bun run deploy:private
```

### Switching an existing Personal installation

Back up the database first. The switch keeps every quiz and report. The teacher
is asked to sign in again, and that sign-in creates their workspace and moves
their quizzes and finished games into it. Quizzes stay private. A game still in
play moves at the next sign-in after it ends.

If the teacher account uses a password and its email was never confirmed, sign in
with that password first and open the confirmation link that is emailed. Google and
GitHub refuse to join an unconfirmed account. Email delivery must therefore work
before the switch. Do not switch back to Personal mode afterwards: work that
belongs to a workspace is not shown there.

### Accounts and limits

Signed-out visitors see a public homepage at `/`. Personal and School
installations send them to sign-in instead.

Each account with a verified email gets a Free tenant and a private owner
workspace. See [hosted sign-in](AUTH.md#hosted-sign-in). Personal and School
deployments retain their existing password and setup-code flows.
Each workspace gets 20 AI drafts per UTC day unless `QUIZ_AI_DAILY_LIMIT` sets
another positive limit. All workspaces together get 200 unless
`QUIZ_AI_TOTAL_DAILY_LIMIT` sets another positive limit. These count requests,
not cost, so also watch provider spending. Billing and paid-plan limits remain future work.

Teachers can connect Claude, ChatGPT and other AI apps to their quizzes. Set
`AI_APPS_ENABLED` to `false` to turn that off. See [AI apps](AI_APPS.md#for-operators).

## Before pushing source

```sh
bun run check:public
git status --short
git diff --cached
```

The repository guard rejects tracked `.deploy/` files and checks tracked text
against your private target values and secrets without printing matching contents.
The private deployment also checks its built client for configured private values.
Keep a secure backup of `.deploy/target.json` and `.deploy/secrets.json`; ignored
files are not recoverable from Git.

Sources: [Vite configuration](https://developers.cloudflare.com/workers/vite-plugin/reference/api/),
[Wrangler deploy](https://developers.cloudflare.com/workers/wrangler/commands/workers/#deploy),
[Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

## Validation

The private workflow has been exercised against a fresh Cloudflare installation:
database creation and migrations, atomic code/secrets upload, and anonymous live
browser checks passed. Sign-in/setup, private-route redirects, join-code-prefill,
dark mode, social-image hashes, and no-JavaScript reset-page protections were
verified. No teacher account was created and no email was sent during verification.

The library/deployment suite passes 48 tests, including target mismatch and
template-ID rejection. TypeScript, frozen Bun installation, private build/dry run,
public-file hygiene and private client-value checks pass. Personal deployment
identifiers and URLs are intentionally omitted from these tracked notes.
