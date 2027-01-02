import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import {
  loadAccount,
  useAccountControls,
} from "@/components/auth/account-controls";
import { WorkspaceSidebar } from "@/components/quiz/workspace-chrome";
import { WorkspaceControls } from "@/components/workspaces/workspace-controls";
import {
  WorkspaceManager,
  workspaceTabs,
  type WorkspaceTab,
} from "@/components/workspaces/workspace-manager";
import { WorkspaceSettings } from "@/components/workspaces/workspace-settings";
import { roleLabel } from "@/components/workspaces/role-label";
import { getTeacher } from "@/lib/auth.functions";
import { listGames } from "@/lib/live/reports.functions";
import { socialHead } from "@/lib/social";
import { useHydrated } from "@/lib/use-hydrated";
import { canManageMembers } from "@/lib/workspace-policy";
import {
  getWorkspaceManagement,
  getWorkspaceState,
} from "@/lib/workspaces.functions";

export const Route = createFileRoute("/workspace")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: WorkspaceTab } => ({
    tab: workspaceTabs.find((tab) => tab === search.tab && tab !== "members"),
  }),
  beforeLoad: async () => {
    const teacher = await getTeacher();
    if (!teacher) throw redirect({ to: "/login", search: {} });
    return { teacher };
  },
  loader: async () => {
    const [workspace, account, games] = await Promise.all([
      getWorkspaceState(),
      loadAccount(),
      listGames({ data: { page: 1 } }),
    ]);
    const { active } = workspace;
    if (!active) throw redirect({ to: "/" });
    const management = canManageMembers(active.role)
      ? await getWorkspaceManagement()
      : null;
    return { workspace, active, account, management, openGames: games.open };
  },
  head: ({ match }) => {
    const head = socialHead("app", match.context.siteOrigin);
    return { ...head, meta: [...head.meta, { title: "Workspace | Funkwiz" }] };
  },
  component: Workspace,
});

function Workspace() {
  const {
    workspace,
    active,
    account: settings,
    management,
    openGames,
  } = Route.useLoaderData();
  const { teacher } = Route.useRouteContext();
  const { tab } = Route.useSearch();
  const navigate = useNavigate();
  const account = useAccountControls(teacher, settings);
  const hydrated = useHydrated();
  // A personal classroom or a self-hosted workspace has no Joining tab.
  const shown =
    tab === "joining" && !management?.joining ? "members" : (tab ?? "members");
  return (
    <div className="app-shell school-shell" inert={!hydrated}>
      <a className="skip-link" href="#main">
        Skip to workspace
      </a>
      <WorkspaceSidebar
        current="workspace"
        openGames={openGames}
        teacher={teacher}
        workspaceName={active.name}
        onAccount={() => account.openAccount()}
        onCreate={() => navigate({ to: "/", search: { open: "create" } })}
        onImport={() => navigate({ to: "/", search: { open: "import" } })}
      />
      <div className="main-shell">
        <header className="topbar library-topbar school-topbar">
          <WorkspaceControls state={workspace} managing />
          <div className="workspace-header-actions">{account.menu}</div>
        </header>
        <main id="main" className="workspace-main">
          <div className="page-heading reveal-in">
            <div>
              <div className="eyebrow">GOOD COMPANY, GREAT CLASSROOMS</div>
              <h1>{active.name}</h1>
              <p>
                {management
                  ? "Manage your team, its access and the workspace itself."
                  : `You are ${active.role === "admin" ? "an" : "a"} ${roleLabel(active.role)} here.`}
              </p>
            </div>
          </div>
          <div className="mt-6 max-w-3xl space-y-5">
            {management ? (
              <WorkspaceManager
                key={active.id}
                active={active}
                hosted={workspace.hosted}
                data={management}
                tab={shown}
                onTab={(next) =>
                  void navigate({
                    to: "/workspace",
                    search: { tab: next === "members" ? undefined : next },
                    replace: true,
                  })
                }
              />
            ) : (
              <WorkspaceSettings
                key={active.id}
                active={active}
                hosted={workspace.hosted}
                members={[]}
              />
            )}
          </div>
        </main>
      </div>
      {account.dialog}
    </div>
  );
}
