# Use Funkwiz in Claude, ChatGPT and other AI apps

Teachers can let an AI app work with their Funkwiz quizzes: "Make a ten-question
quiz about photosynthesis for 12-year-olds and save it to Funkwiz." The app uses the
teacher's own plan there. Funkwiz doesn't run or pay for that AI.

## Connect an app

1. In Funkwiz, open **Account settings → Use Funkwiz in your AI app**.
2. Choose your app and follow the step it shows. Most need only the address, which
   is your Funkwiz address followed by `/mcp`, such as
   `https://funkwiz.ossafrica.org/mcp`.
3. The app opens Funkwiz. Sign in, choose **Read and change** or **Read only**, and
   select **Allow**.

Only allow a request you just started yourself. Apps never see your Funkwiz password.

There are steps for Claude, ChatGPT, Grok, Claude Code, Codex, Gemini CLI, Visual
Studio Code and Cursor. Other apps and agents on your own computer that support
remote MCP servers can use the same address. Other websites can't connect.

To stop an app, choose **Disconnect** in the same place. That works at once.

## What an app can do

| Tool            | What it does                                                                    |
| --------------- | ------------------------------------------------------------------------------- |
| `list_quizzes`  | Lists the quizzes you wrote                                                     |
| `read_quiz`     | Reads one of them, with its answers                                             |
| `create_quiz`   | Saves a new quiz as a private draft and gives you a link to it                  |
| `add_questions` | Adds questions to the end of a quiz                                             |
| `change_quiz`   | Changes a quiz's title, description or cover, or rewrites some of its questions |

The last three need **Read and change**. An app can't:

- see students, live games, results, or quizzes that other teachers wrote
- host a game, share a quiz, or delete a quiz or a question

If you belong to several workspaces, choose where new quizzes go when you connect.
Change it later in Account settings. Without a choice they go to your own classroom
on the hosted service, or to the first workspace you joined on a School installation. Check every question before class:
AI can be wrong. Earlier wording isn't kept when an app rewrites a question.

What an app reads goes to the company that runs it. Don't keep personal information
about students in a quiz.

## For operators

The hosted service has this on. To turn it off, set `AI_APPS_ENABLED` to `false`. On
Personal and School installations it is off unless `AI_APPS_ENABLED` is `true`; apps
that run on the web, such as Claude and ChatGPT, also need the installation to have a
public HTTPS address.

- **Sign-in** is Better Auth's OAuth provider (`src/lib/ai-apps/sign-in.server.ts`).
  Claude, Claude Code, ChatGPT, Codex and VS Code are known by a page on their
  maker's site, which also says where answers may go. Others sign themselves up, and
  only exact callback addresses are accepted (`src/lib/ai-apps/apps.ts`).
- **Permission** is checked on every request, not only when a pass is issued. It ends
  when the teacher disconnects the app, leaves the workspace or deletes the account.
- **Limits:** 2,000 requests a day for each teacher, and no new quizzes from an app
  once a teacher has 500. Both only stop a runaway app.
- **Changes** carry the version the app last read. If the quiz changed since, nothing
  is saved and the app must read it again.
- **Storage:** migration `0008_ai_apps` adds tables for the apps teachers allowed and
  the scrambled passes that keep them connected. Apps that nobody allowed are removed
  after a week.
