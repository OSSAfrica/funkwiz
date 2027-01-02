import { createFileRoute, notFound } from "@tanstack/react-router";
import { LegalPage, type LegalSection } from "@/components/legal-page";
import { getLegalDetails } from "@/lib/auth.functions";
import { socialHead } from "@/lib/social";

export const Route = createFileRoute("/privacy")({
  loader: async () => {
    const details = await getLegalDetails();
    if (!details.hosted) throw notFound();
    return details;
  },
  head: ({ match }) => socialHead("privacy", match.context.siteOrigin),
  component: () => (
    <LegalPage
      title="Privacy notice"
      intro="What this service keeps, why, and how to remove it."
      sections={sections}
      operator={Route.useLoaderData().operator}
    />
  ),
});

const sections: LegalSection[] = [
  {
    title: "What we keep about teachers",
    text: [
      "Your name, email address, optional photo, and how you sign in. Passwords are stored only as a one-way hash. If you use Google or GitHub, we store your account identifier and the access details they return.",
      "While you are signed in, we keep your session with its IP address and browser type. We also briefly use IP addresses to limit repeated requests.",
      "The quizzes you write, the games you host, their reports, your workspaces and their names and logos, requests to join a school or organization, and a log of workspace changes such as invitations, sharing, and who joined, left or was removed.",
    ],
  },
  {
    title: "What we keep about students",
    text: [
      "Students need no account. They enter a nickname, and we keep their answers, response times and score. Ask students to use a nickname that does not identify them.",
      "A live game’s data is deleted 24 hours after it finishes, or eight hours after it was created if it never does. The teacher’s report, with nicknames and results, stays until the teacher or a workspace owner or admin deletes it, or the account or workspace is deleted.",
      "Teachers and schools decide whether to use Funkwiz with their class, and are responsible for any notice or permission their students or parents need.",
    ],
  },
  {
    title: "AI quiz drafts",
    text: [
      "When you ask for an AI draft, the text and images you provide are sent to the AI service to write the questions. If you add your own Claude key, they go to Anthropic under your own agreement with it instead. The key is kept in your browser and passes through our server with each request; we do not save it. We count your requests to enforce daily limits, but do not save the source material.",
      "Do not include students’ personal information in that material.",
    ],
  },
  {
    title: "AI apps you connect",
    text: [
      "You can let an AI app, such as Claude or ChatGPT, read the quizzes you wrote and, if you choose, create and edit them. What the app reads goes to the company that runs it, under your agreement with that company. Apps cannot see students or their results.",
      "We keep which apps you allowed, when, and what keeps them connected, and we count their requests. Disconnect an app in Account settings to remove its access.",
    ],
  },
  {
    title: "Who processes it",
    text: [
      "Cloudflare hosts the service, its database and, by default, its AI models. An email provider delivers account emails. Google or GitHub is involved only if you sign in with it.",
      "We do not sell personal information or show advertising.",
    ],
  },
  {
    title: "Cookies and browser storage",
    text: [
      "We use cookies to keep teachers signed in and to let students rejoin their game. Your browser also stores your appearance and sound choices, and your Claude key if you add one, until you sign out. There are no advertising or analytics cookies.",
      "Where a security check appears on a form, Cloudflare Turnstile processes technical information about your browser to tell people from bots.",
    ],
  },
  {
    title: "Deleting your data",
    text: [
      "Open Account settings and choose Delete my account. Your account, drafts and any workspace only you use are deleted immediately.",
      "Quizzes you shared in other people’s workspaces, and reports of games you hosted there, stay with that workspace and pass to one of its owners. The same happens if you leave a workspace, except that someone who removes you can choose another colleague. Entries in its activity log stay without your name. Backups can hold deleted data for a limited time.",
      "When an owner closes a school or organization, everyone in it sees a notice for 14 days. Then its members, reports, settings and activity log are deleted, and quizzes return to their authors’ own classrooms.",
      "To see, correct or object to how we use your information, or to ask about a student, contact us.",
    ],
  },
];
