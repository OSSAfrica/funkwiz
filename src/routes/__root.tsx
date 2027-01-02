import { useEffect, useState } from "react";
import {
  HeadContent,
  Scripts,
  createRootRoute,
  useRouter,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { TanStackDevtools } from "@tanstack/react-devtools";

import { Button } from "@/components/ui/button";

import { ThemeToggle } from "@/components/theme-toggle";
import { themeBootScript } from "@/lib/theme";

import { socialHead } from "@/lib/social";
import { getPublicSiteOrigin } from "@/lib/social-origin";
import { getClassroomOrigin } from "@/lib/classroom.functions";
import { ClassroomNotice } from "@/components/classroom-notice";

import appCss from "../styles.css?url";

export const Route = createRootRoute({
  beforeLoad: async () => {
    const [siteOrigin, classroomOrigin] = await Promise.all([
      getPublicSiteOrigin(),
      getClassroomOrigin(),
    ]);
    return { siteOrigin, classroomOrigin };
  },
  head: ({ match }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      ...socialHead("app", match.context.siteOrigin).meta,
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
    ],
  }),
  shellComponent: RootDocument,
  errorComponent: WorkspaceError,
});

function RootDocument({ children }: { children: React.ReactNode }) {
  const { classroomOrigin } = Route.useRouteContext();
  return (
    <html lang="en" prefix="og: https://ogp.me/ns#" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
        <HeadContent />
      </head>
      <body>
        <PageProgress />
        <ClassroomNotice origin={classroomOrigin} />
        {children}
        <ThemeToggle />
        {import.meta.env.DEV && (
          <TanStackDevtools
            config={{ position: "bottom-left" }}
            plugins={[
              {
                name: "TanStack Router",
                render: <TanStackRouterDevtoolsPanel />,
              },
            ]}
          />
        )}
        <Scripts />
      </body>
    </html>
  );
}

/** Shows that a page is on its way. CSS waits a moment, so quick ones don't flash. */
function PageProgress() {
  const loading = useRouterState({
    select: (state) => state.status === "pending",
  });
  return loading ? (
    <div
      className="page-progress"
      role="progressbar"
      aria-label="Loading page"
    />
  ) : null;
}

/** When the last automatic retry ran, so a lasting outage isn't hammered. */
let retriedAt = -Infinity;

function WorkspaceError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    // Browsers report a dropped connection as a TypeError.
    if (!(error instanceof TypeError) || Date.now() - retriedAt < 30_000)
      return;
    setRetrying(true);
    const timer = setTimeout(() => {
      retriedAt = Date.now();
      void router
        .invalidate()
        .then(reset)
        .finally(() => setRetrying(false));
    }, 1000);
    return () => clearTimeout(timer);
  }, [error, reset, router]);
  return (
    <main className="workspace-error">
      <div className="auth-form-card">
        <span className="eyebrow">A LITTLE HICCUP</span>
        <h1>Let’s give that another go.</h1>
        <p role="status">
          {retrying
            ? "The connection dropped. Trying again…"
            : "We couldn’t open this page. Check your connection, then try again."}
        </p>
        <Button
          disabled={retrying}
          onClick={() => {
            void router.invalidate().then(reset);
          }}
        >
          Try again
        </Button>
      </div>
    </main>
  );
}
