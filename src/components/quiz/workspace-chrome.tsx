import { PersonAvatar } from "@/components/person-avatar";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CircleHelp,
  FileJson,
  LayoutGrid,
  Plus,
  Radio,
  Sparkles,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { HeroArt } from "./quiz-art";

type SidebarProps = {
  current: "library" | "games" | "workspace";
  /** Quizzes in the library, when this page has loaded them. */
  count?: number;
  openGames: number;
  workspaceName?: string;
  teacher: { id: string; name: string; photo: string | null };
  onAccount: () => void;
  onCreate: () => void;
  onImport: () => void;
  onLibrary?: () => void;
};
export function WorkspaceSidebar({
  current,
  count,
  openGames,
  teacher,
  workspaceName,
  onAccount,
  onCreate,
  onImport,
  onLibrary,
}: SidebarProps) {
  const item = (page: SidebarProps["current"]) => ({
    className: current === page ? "nav-item active" : "nav-item",
    "aria-current": current === page ? ("page" as const) : undefined,
  });
  return (
    <aside className="sidebar">
      <Link className="brand" to="/" aria-label="Funkwiz home">
        <span className="brand-mark">
          <Zap size={26} fill="currentColor" />
        </span>
        <span>
          fun<span className="brand-second">kwiz</span>
          <span className="brand-dot">.</span>
        </span>
      </Link>
      <div className="workspace-label">YOUR TEACHER SPACE</div>
      <nav className="sidebar-nav" aria-label="Main navigation">
        <Link to="/" {...item("library")} onClick={onLibrary}>
          <LayoutGrid size={19} />
          <span>Library</span>
          {count !== undefined && (
            <span className="nav-count" aria-hidden="true">
              {count}
            </span>
          )}
        </Link>
        <Link to="/games" {...item("games")}>
          <Radio size={19} />
          <span>Games</span>
          {openGames > 0 && (
            <span className="nav-live">
              {openGames}
              <span className="sr-only"> still</span> open
            </span>
          )}
        </Link>
        <button
          className="nav-item nav-tools"
          aria-label="Import questions"
          onClick={onImport}
        >
          <FileJson size={19} />
          <span>Import</span>
        </button>
        <Link className="nav-item" to="/help">
          <CircleHelp size={19} />
          <span>Help</span>
        </Link>
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-note">
          <span className="note-spark">✳</span>
          <h3>
            Small prep.
            <br />
            Big “aha!” moments.
          </h3>
          <p>Your next great class starts with a little curiosity.</p>
          <Button onClick={onCreate} variant="secondary">
            Make a quiz
            <Plus size={16} />
          </Button>
        </div>
        <button
          className="teacher-profile"
          onClick={onAccount}
          aria-label="Open teacher account"
        >
          <PersonAvatar seed={teacher.id} photo={teacher.photo} size={34} />
          <div>
            <strong>{teacher.name}</strong>
            <span>{workspaceName ?? "Your private teacher space"}</span>
          </div>
        </button>
      </div>
    </aside>
  );
}
export function WelcomeBanner({ onPractice }: { onPractice: () => void }) {
  return (
    <section
      className="welcome-banner reveal-in"
      aria-labelledby="banner-title"
    >
      <div className="banner-copy">
        <span className="banner-pill">
          <Sparkles size={13} />
          LESS LECTURE. MORE LET’S GO.
        </span>
        <h2 id="banner-title">
          Turn “is this on the test?”
          <br />
          into “one more round!”
        </h2>
        <p>
          Bring your questions. We’ll bring the fun.
          <br className="hidden sm:block" /> Create, customize, and find your
          classroom rhythm.
        </p>
        <Button variant="secondary" onClick={onPractice}>
          Try a practice round
          <ArrowRight size={17} />
        </Button>
      </div>
      <HeroArt />
    </section>
  );
}
