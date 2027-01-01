import { createFileRoute, notFound } from "@tanstack/react-router";
import { LegalPage, type LegalSection } from "@/components/legal-page";
import { getLegalDetails } from "@/lib/auth.functions";
import { socialHead } from "@/lib/social";

export const Route = createFileRoute("/terms")({
  loader: async () => {
    const details = await getLegalDetails();
    if (!details.hosted) throw notFound();
    return details;
  },
  head: ({ match }) => socialHead("terms", match.context.siteOrigin),
  component: () => (
    <LegalPage
      title="Terms of use"
      intro="The ground rules for using this service."
      sections={sections}
      operator={Route.useLoaderData().operator}
    />
  ),
});

const sections: LegalSection[] = [
  {
    title: "Your account",
    text: [
      "Accounts are for teachers and other adults who run quizzes. Use your own email address, keep your sign-in private, and tell us if you think someone else has used it.",
      "Students join with a game code and do not need an account.",
    ],
  },
  {
    title: "Your quizzes",
    text: [
      "Your content stays yours. You let us store it and show it to the people you share it with or host a game for, so that the service can work.",
      "Only add material you have the right to use. When you share a quiz in a workspace, its members can copy it, and it stays there if you delete your account.",
    ],
  },
  {
    title: "Fair use",
    text: [
      "Do not use the service to harass anyone, break the law, collect students’ personal information without permission, send spam, or interfere with other people’s games or accounts.",
      "We may limit usage, and may suspend an account that breaks these terms.",
    ],
  },
  {
    title: "AI drafts",
    text: [
      "AI can be wrong. Check every question and answer before you use a draft with a class.",
    ],
  },
  {
    title: "The service",
    text: [
      "Funkwiz is free and provided as it is. We work to keep it running but cannot promise it will always be available or free of errors, so download anything you cannot afford to lose.",
      "The Funkwiz software is open source under its own licence. These terms cover only this hosted service.",
    ],
  },
  {
    title: "Changes",
    text: [
      "We may update these terms. If a change matters to how you use the service, we will tell you before it takes effect. You can stop using Funkwiz and delete your account at any time.",
    ],
  },
];
