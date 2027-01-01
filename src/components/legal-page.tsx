import { Link } from "@tanstack/react-router";
import { LiveBrand } from "@/components/live/live-common";

export type LegalSection = { title: string; text: string[] };
export function LegalPage({
  title,
  intro,
  sections,
  operator,
}: {
  title: string;
  intro: string;
  sections: LegalSection[];
  operator: { name: string; email: string } | null;
}) {
  return (
    <main className="help-page">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <Link to="/login" search={{}} aria-label="Funkwiz sign-in">
          <LiveBrand />
        </Link>
        <nav className="flex gap-4 text-sm font-bold" aria-label="Policies">
          <Link to="/privacy">Privacy</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/help">Help</Link>
        </nav>
      </header>
      <section className="help-hero legal-hero">
        <h1>{title}</h1>
        <p>{intro}</p>
      </section>
      {!operator && (
        <p className="legal-draft" role="note">
          <strong>Draft.</strong> The operator of this service has not reviewed
          or adopted this page yet.
        </p>
      )}
      {sections.map((section) => (
        <section key={section.title} className="help-section legal-section">
          <h2>{section.title}</h2>
          {section.text.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </section>
      ))}
      <section className="help-section legal-section">
        <h2>Contact</h2>
        {operator ? (
          <p>
            {operator.name} runs this service. Write to{" "}
            <a href={`mailto:${operator.email}`} className="underline">
              {operator.email}
            </a>
            .
          </p>
        ) : (
          <p>The operator’s name and contact address will appear here.</p>
        )}
      </section>
    </main>
  );
}
