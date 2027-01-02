import { socialHead } from "@/lib/social";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  createFileRoute,
  redirect,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import {
  ArrowRight,
  Check,
  ChevronRight,
  CircleHelp,
  FileJson,
  FolderInput,
  Monitor,
  Plus,
  Search,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  quizSortOptions,
  sortQuizzes,
  type QuizSort,
} from "@/lib/quiz-library";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  WorkspaceSidebar,
  WelcomeBanner,
} from "@/components/quiz/workspace-chrome";
import {
  WorkspaceDialog,
  type WorkspaceModal,
} from "@/components/quiz/workspace-dialog";
import { QuizCard } from "@/components/quiz/quiz-card";
import { readBrowserDrafts, useQuizLibrary } from "@/lib/quiz-store";
import {
  loadAccount,
  useAccountControls,
} from "@/components/auth/account-controls";
import { getLegalDetails, getTeacher } from "@/lib/auth.functions";
import { LandingPage } from "@/components/landing/landing-page";
import { listQuizzes } from "@/lib/quizzes.functions";
import { RecentGames } from "@/components/live/recent-games";
import { listRecentGames } from "@/lib/live/reports.functions";
import { openLiveRoom } from "@/lib/live/client";
import {
  getWorkspaceState,
  openWorkspaceOfQuiz,
} from "@/lib/workspaces.functions";
import {
  SchoolWelcome,
  WorkspaceControls,
} from "@/components/workspaces/workspace-controls";
import { canManageMembers } from "@/lib/workspace-policy";
import { newQuiz } from "@/lib/quiz";

async function loadLibrary() {
  const [quizzes, account, recent, workspace] = await Promise.all([
    listQuizzes(),
    loadAccount(),
    listRecentGames(),
    getWorkspaceState(),
  ]);
  return { quizzes, account, recent, workspace };
}
type LibraryData = Awaited<ReturnType<typeof loadLibrary>>;
type Teacher = NonNullable<Awaited<ReturnType<typeof getTeacher>>>;

export const Route = createFileRoute("/")({
  // Lets other pages' sidebars open a library tool.
  validateSearch: (
    search: Record<string, unknown>,
  ): { open?: "create" | "import"; quiz?: string } => ({
    open:
      search.open === "create" || search.open === "import"
        ? search.open
        : undefined,
    // AI apps give teachers a link to what they made.
    quiz:
      typeof search.quiz === "string" && /^[0-9a-f-]{36}$/.test(search.quiz)
        ? search.quiz
        : undefined,
  }),
  beforeLoad: async ({ search }) => {
    const teacher = await getTeacher();
    if (teacher) return { teacher, service: null };
    if (search.quiz)
      throw redirect({
        to: "/login",
        search: { next: `/?quiz=${search.quiz}` },
      });
    // A public service introduces itself. Private installations go to sign-in.
    const service = await getLegalDetails();
    if (!service.hosted) throw redirect({ to: "/login", search: {} });
    return { teacher: null, service };
  },
  loader: ({ context }) => (context.teacher ? loadLibrary() : null),
  head: ({ match }) =>
    socialHead(
      match.context.teacher ? "app" : "landing",
      match.context.siteOrigin,
    ),
  component: Index,
});

const subscribeHydration = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

function Index() {
  const initial = Route.useLoaderData();
  const { teacher, service } = Route.useRouteContext();
  return teacher && initial ? (
    <Home teacher={teacher} initial={initial} />
  ) : (
    <LandingPage operator={service?.operator?.name ?? null} />
  );
}
function Home({
  teacher,
  initial,
}: {
  teacher: Teacher;
  initial: LibraryData;
}) {
  const account = useAccountControls(teacher, initial.account);
  return (
    <>
      {initial.workspace.school && !initial.workspace.active ? (
        <SchoolWelcome
          state={initial.workspace}
          name={teacher.name}
          accountMenu={account.menu}
        />
      ) : (
        <Library
          key={`${initial.workspace.active?.id ?? "personal"}:${initial.workspace.active?.role ?? "teacher"}:${initial.quizzes.map((quiz) => quiz.id).join(",")}`}
          teacher={teacher}
          initial={initial}
          accountMenu={account.menu}
          onAccount={() => account.openAccount()}
        />
      )}
      {account.dialog}
    </>
  );
}
function Library({
  teacher,
  initial,
  accountMenu,
  onAccount,
}: {
  teacher: Teacher;
  initial: LibraryData;
  accountMenu: ReactNode;
  onAccount: () => void;
}) {
  const navigate = useNavigate();
  const router = useRouter();
  const [hosting, setHosting] = useState(false);
  const { quizzes, error, busy, save, remove, migrate, share, copy } =
    useQuizLibrary(initial.quizzes);
  const [migrationError, setMigrationError] = useState("");
  const { open, quiz: linked } = Route.useSearch();
  const [modal, setModal] = useState<WorkspaceModal>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!open) return;
    setModal(
      open === "import"
        ? { type: "import" }
        : { type: "editor", quiz: newQuiz() },
    );
    void navigate({ to: "/", search: {}, replace: true });
  }, [open, navigate]);
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    clientReady,
    serverReady,
  );
  useEffect(() => {
    if (!linked) return;
    const quiz = quizzes.find(({ id }) => id === linked);
    const done = () => navigate({ to: "/", search: {}, replace: true });
    if (quiz && quiz.canEdit !== false) {
      setModal({ type: "editor", quiz });
      void done();
      return;
    }
    let current = true;
    const missing = () => {
      if (!current) return;
      setNotice("We couldn’t find that quiz. It may have been deleted.");
      void done();
    };
    // After a switch the library loads again, and this opens the quiz there.
    openWorkspaceOfQuiz({ data: linked })
      .then(({ opened }) => (opened && !quiz ? router.invalidate() : missing()))
      .catch(missing);
    return () => {
      current = false;
    };
  }, [linked, quizzes, navigate, router]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState<QuizSort>("newest");
  const filtered = sortQuizzes(
    quizzes.filter(
      (q) =>
        (filter === "all" ||
          (filter === "mine"
            ? !q.isExample && q.canEdit !== false
            : filter === "shared"
              ? q.visibility === "workspace"
              : q.isExample)) &&
        `${q.title} ${q.description}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    ),
    sort,
  );
  const mine = quizzes.filter(
    (q) => !q.isExample && q.canEdit !== false,
  ).length;
  function openEditor() {
    setModal({ type: "editor", quiz: newQuiz() });
  }
  function openBrowserDrafts() {
    const legacy = readBrowserDrafts();
    setMigrationError(legacy.error);
    setModal({
      type: "migrate",
      drafts: legacy.drafts.filter(
        (draft) =>
          !quizzes.some((quiz) => quiz.id === draft.id && !quiz.isExample),
      ),
    });
  }
  return (
    <div
      className={
        initial.workspace.school ? "app-shell school-shell" : "app-shell"
      }
      inert={!hydrated}
    >
      <a className="skip-link" href="#main">
        Skip to quiz library
      </a>
      <WorkspaceSidebar
        current="library"
        count={quizzes.length}
        openGames={initial.recent.open}
        teacher={teacher}
        workspaceName={initial.workspace.active?.name}
        onAccount={onAccount}
        onCreate={openEditor}
        onImport={() => setModal({ type: "import" })}
        onLibrary={() => {
          setFilter("all");
          setSearch("");
          document
            .getElementById("library-heading")
            ?.scrollIntoView({ behavior: "instant" });
        }}
      />
      <div className="main-shell">
        <header
          className={
            initial.workspace.school
              ? "topbar library-topbar school-topbar"
              : "topbar library-topbar"
          }
        >
          {initial.workspace.school ? (
            <WorkspaceControls state={initial.workspace} />
          ) : (
            <div className="breadcrumb">
              Workspace
              <ChevronRight size={14} />
              <span>Library</span>
            </div>
          )}
          <div className="workspace-header-actions">
            <button
              className="help-link"
              onClick={openBrowserDrafts}
              aria-label="Browser drafts"
            >
              <FolderInput size={17} />
              <span>Browser drafts</span>
            </button>{" "}
            <button
              className="help-link"
              onClick={() => setModal({ type: "guide" })}
            >
              <CircleHelp size={17} />
              <span>Quick guide</span>
            </button>
            {accountMenu}
          </div>
        </header>
        <main id="main" className="workspace-main">
          <div className="page-heading reveal-in">
            <div>
              <div className="eyebrow">A GOOD DAY TO GET CURIOUS</div>
              <h1>
                Let’s make learning <span>play.</span>
                <svg viewBox="0 0 120 12" aria-hidden="true">
                  <path d="M3 8Q55 -2 117 6" />
                </svg>
              </h1>
              <p>A room full of minds. A quiz full of possibilities.</p>
            </div>
            <Button size="lg" onClick={openEditor}>
              <Plus size={19} />
              Create a quiz
            </Button>
          </div>
          <WelcomeBanner
            onPractice={() => setModal({ type: "setup", quiz: quizzes[0] })}
          />
          <div className="quick-actions reveal-in">
            <button onClick={openEditor}>
              <span className="quick-icon bg-[#fce7dc]">
                <Plus size={21} />
              </span>
              <span>
                <strong>Start from a spark</strong>
                <small>Build a quiz, one question at a time</small>
              </span>
              <ArrowRight size={19} />
            </button>
            <button onClick={() => setModal({ type: "import" })}>
              <span className="quick-icon bg-[#e9e3fb]">
                <FileJson size={21} />
              </span>
              <span>
                <strong>Skip the copy-paste marathon</strong>
                <small>Import questions from your AI tool</small>
              </span>
              <ArrowRight size={19} />
            </button>
          </div>
          <section
            className="library-section reveal-in"
            aria-labelledby="library-heading"
            // Proton Pass injects data-protonpass-form here before hydration.
            // This exception covers this element's attributes, not its children.
            suppressHydrationWarning
          >
            <div className="library-heading">
              <div>
                <h2 id="library-heading">
                  Your quiz collection <span>{quizzes.length}</span>
                </h2>
                <p>A little something to get the neurons firing.</p>
              </div>
              <div className="search-field">
                <Search size={17} />
                <Input
                  aria-label="Search quizzes"
                  placeholder="Find a quiz…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>
            <div className="library-toolbar">
              <Tabs value={filter} onValueChange={setFilter}>
                <TabsList>
                  <TabsTrigger value="all">All quizzes</TabsTrigger>
                  <TabsTrigger value="mine">
                    My drafts <span className="tab-count">{mine}</span>
                  </TabsTrigger>
                  {initial.workspace.school && (
                    <TabsTrigger value="shared">Shared library</TabsTrigger>
                  )}
                  <TabsTrigger value="examples">Try an example</TabsTrigger>
                </TabsList>
              </Tabs>
              <Select
                value={sort}
                onValueChange={(value) => setSort(value as QuizSort)}
              >
                <SelectTrigger
                  className="library-sort"
                  aria-label="Sort quizzes"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(quizSortOptions).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="storage-label">
                <ShieldCheck size={14} />
                {initial.workspace.school
                  ? "Private drafts · Share when ready"
                  : "Saved to your account"}
              </span>
            </div>
            {(error || notice) && (
              <div
                className={error ? "notice error-notice" : "notice"}
                role={error ? "alert" : "status"}
              >
                {error || (
                  <>
                    <Check size={16} />
                    {notice}
                  </>
                )}
              </div>
            )}
            <div className="quiz-grid">
              {filtered.map((quiz) => (
                <QuizCard
                  key={quiz.id}
                  quiz={quiz}
                  school={initial.workspace.school}
                  busy={busy}
                  onAction={async (type, quiz) => {
                    if (type === "share") {
                      try {
                        await share(quiz);
                        setNotice(
                          quiz.visibility === "workspace"
                            ? "Quiz is private again. Existing copies and game snapshots are unchanged."
                            : "Quiz shared with this workspace. Colleagues can copy it into their own drafts.",
                        );
                      } catch {
                        /* Sharing errors stay visible. */
                      }
                    } else if (type === "copy") {
                      try {
                        const copied = await copy(quiz);
                        setModal({ type: "editor", quiz: copied });
                        setFilter("mine");
                      } catch {
                        /* Copy errors stay visible. */
                      }
                    } else setModal({ type, quiz });
                  }}
                />
              ))}
            </div>
            {filtered.length === 0 && (
              <div className="empty-state">
                <Search size={32} />
                <h3>
                  {search
                    ? "No quizzes in this corner of the universe."
                    : "Your next great quiz starts here."}
                </h3>
                <p>
                  {search
                    ? "Try another search or check a different tab."
                    : "Create your own or import a set of questions."}
                </p>
                <Button
                  variant="outline"
                  onClick={search ? () => setSearch("") : openEditor}
                >
                  {search ? "Clear search" : "Create a quiz"}
                </Button>
              </div>
            )}
          </section>
          <RecentGames
            recent={initial.recent}
            workspaceReports={
              initial.workspace.school &&
              canManageMembers(initial.workspace.active?.role)
            }
          />
          <section className="bottom-note">
            <div className="flex items-center gap-3">
              <span className="bottom-note-icon">
                <Monitor size={20} />
              </span>
              <p>
                <strong>Your class. Your pace.</strong>
                <span>
                  One timer or many. Your screen or theirs. You’re in the
                  driver’s seat.
                </span>
              </p>
            </div>
            <button onClick={() => setModal({ type: "guide" })}>
              Meet your game controls
              <ArrowRight size={16} />
            </button>
          </section>
          <footer className="workspace-footer">
            <span>Made for curious minds & happy classrooms.</span>
            <span>
              <span className="tiny-dot" /> Teacher workspace · Live & playful
            </span>
          </footer>
        </main>
      </div>
      <WorkspaceDialog
        modal={modal}
        onChange={setModal}
        busy={busy || hosting}
        error={modal?.type === "migrate" ? error || migrationError : error}
        onSave={async (quiz) => {
          await save(quiz);
          setModal(null);
          setFilter("mine");
          setNotice(`“${quiz.title}” saved to your account.`);
        }}
        onDelete={async (quiz) => {
          try {
            await remove(quiz.id);
            setModal(null);
            setNotice("Quiz removed from your account.");
          } catch {
            /* Error remains visible in the dialog. */
          }
        }}
        onHost={async (quiz, settings) => {
          setHosting(true);
          try {
            const room = await openLiveRoom(quiz.id, settings);
            await navigate({ to: "/host/$code", params: { code: room.code } });
          } finally {
            setHosting(false);
          }
        }}
        onCopy={async (drafts) => {
          try {
            const imported = await migrate(drafts);
            setModal(null);
            setFilter("mine");
            setNotice(
              `${imported} browser ${imported === 1 ? "draft" : "drafts"} copied to your account. Originals were kept.`,
            );
          } catch {
            /* Originals remain untouched and the dialog shows the error. */
          }
        }}
      />
    </div>
  );
}
