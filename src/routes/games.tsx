import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, ChevronRight, Radio } from "lucide-react";
import {
  loadAccount,
  useAccountControls,
} from "@/components/auth/account-controls";
import { GameList } from "@/components/live/recent-games";
import { WorkspaceSidebar } from "@/components/quiz/workspace-chrome";
import { Button } from "@/components/ui/button";
import { WorkspaceControls } from "@/components/workspaces/workspace-controls";
import { Link } from "@tanstack/react-router";
import { getTeacher } from "@/lib/auth.functions";
import { listGames } from "@/lib/live/reports.functions";
import { socialHead } from "@/lib/social";
import { useHydrated } from "@/lib/use-hydrated";
import { canManageMembers } from "@/lib/workspace-policy";
import { getWorkspaceState } from "@/lib/workspaces.functions";

export const Route = createFileRoute("/games")({
  validateSearch: (search: Record<string, unknown>): { page?: number } => {
    const page = Number(search.page);
    return {
      page:
        Number.isInteger(page) && page > 1 && page <= 100_000
          ? page
          : undefined,
    };
  },
  beforeLoad: async () => {
    const teacher = await getTeacher();
    if (!teacher) throw redirect({ to: "/login", search: {} });
    return { teacher };
  },
  loaderDeps: ({ search }) => ({ page: search.page ?? 1 }),
  loader: async ({ deps }) => {
    const [games, account, workspace] = await Promise.all([
      listGames({ data: { page: deps.page } }),
      loadAccount(),
      getWorkspaceState(),
    ]);
    // The library page owns first-time workspace setup.
    if (workspace.school && !workspace.active) throw redirect({ to: "/" });
    return { games, account, workspace };
  },
  head: ({ match }) => {
    const head = socialHead("app", match.context.siteOrigin);
    return { ...head, meta: [...head.meta, { title: "Games | Funkwiz" }] };
  },
  component: Games,
});

function Games() {
  const { games, account: settings, workspace } = Route.useLoaderData();
  const { teacher } = Route.useRouteContext();
  const navigate = useNavigate();
  const account = useAccountControls(teacher, settings);
  const hydrated = useHydrated();
  const manager = workspace.school && canManageMembers(workspace.active?.role);
  return (
    <div
      className={workspace.school ? "app-shell school-shell" : "app-shell"}
      inert={!hydrated}
    >
      <a className="skip-link" href="#main">
        Skip to games
      </a>
      <WorkspaceSidebar
        current="games"
        openGames={games.open}
        teacher={teacher}
        workspaceName={workspace.active?.name}
        onAccount={() => account.openAccount()}
        onCreate={() => navigate({ to: "/", search: { open: "create" } })}
        onImport={() => navigate({ to: "/", search: { open: "import" } })}
      />
      <div className="main-shell">
        <header
          className={
            workspace.school
              ? "topbar library-topbar school-topbar"
              : "topbar library-topbar"
          }
        >
          {workspace.school ? (
            <WorkspaceControls state={workspace} />
          ) : (
            <div className="breadcrumb">
              Workspace
              <ChevronRight size={14} />
              <span>Games</span>
            </div>
          )}
          <div className="workspace-header-actions">{account.menu}</div>
        </header>
        <main id="main" className="workspace-main games-page">
          <div className="page-heading reveal-in">
            <div>
              <div className="eyebrow">EVERY ROUND, ONE PLACE</div>
              <h1>{manager ? "Workspace games" : "Your games"}</h1>
              <p>
                {manager
                  ? "Resume your open games, or review any finished report in this workspace."
                  : "Resume an open game, or look back at a finished one."}
              </p>
            </div>
          </div>
          {games.total === 0 ? (
            <div className="empty-state">
              <Radio size={32} />
              <h2>No games yet.</h2>
              <p>Pick a quiz and host it. Its report will be waiting here.</p>
              <Button asChild>
                <Link to="/">Choose a quiz</Link>
              </Button>
            </div>
          ) : (
            <>
              <GameList games={games.games} />
              <Pagination
                page={games.page}
                pageCount={games.pageCount}
                total={games.total}
              />
            </>
          )}
        </main>
      </div>
      {account.dialog}
    </div>
  );
}

function Pagination({
  page,
  pageCount,
  total,
}: {
  page: number;
  pageCount: number;
  total: number;
}) {
  const label = `${total} ${total === 1 ? "game" : "games"}`;
  if (pageCount === 1) return <p className="games-total">{label}</p>;
  const target = (next: number) => ({ page: next > 1 ? next : undefined });
  return (
    <nav className="games-pagination" aria-label="Games pages">
      <PageButton
        enabled={page > 1}
        search={target(page - 1)}
        label="Newer games"
      >
        <ArrowLeft size={16} /> Newer
      </PageButton>
      <p role="status">
        Page {page} of {pageCount}
        <span> · {label}</span>
      </p>
      <PageButton
        enabled={page < pageCount}
        search={target(page + 1)}
        label="Older games"
      >
        Older <ArrowRight size={16} />
      </PageButton>
    </nav>
  );
}
function PageButton({
  enabled,
  search,
  label,
  children,
}: {
  enabled: boolean;
  search: { page?: number };
  label: string;
  children: React.ReactNode;
}) {
  return enabled ? (
    <Button variant="outline" asChild>
      <Link to="/games" search={search} aria-label={label}>
        {children}
      </Link>
    </Button>
  ) : (
    <Button variant="outline" disabled aria-label={label}>
      {children}
    </Button>
  );
}
