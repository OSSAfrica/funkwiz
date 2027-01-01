import { ClientOnly, Link } from "@tanstack/react-router";
import { ArrowRight, Radio, Trophy } from "lucide-react";
import type { listRecentGames } from "@/lib/live/reports.functions";
import { formatQuizCreatedAt } from "@/lib/quiz-library";

type Games = Awaited<ReturnType<typeof listRecentGames>>;

export function RecentGames({
  recent,
  workspaceReports,
}: {
  recent: Games;
  workspaceReports?: boolean;
}) {
  if (!recent.games.length) return null;
  return (
    <section className="recent-games" aria-labelledby="recent-games-heading">
      <div className="recent-games-heading">
        <div className="live-section-heading">
          <span className="eyebrow">KEEP THE GOOD QUESTIONS GOING</span>
          <h2 id="recent-games-heading">
            {workspaceReports
              ? "Workspace reports & your games"
              : "Your recent games"}
          </h2>
        </div>
        {recent.total > recent.games.length && (
          <Link to="/games" className="recent-games-all">
            See all {recent.total} games
            <ArrowRight size={15} />
          </Link>
        )}
      </div>
      <GameList games={recent.games} />
    </section>
  );
}

export function GameList({ games }: { games: Games["games"] }) {
  return (
    <div className="recent-game-list">
      {games.map((game) => {
        const ended = game.status === "finished" || game.status === "closed";
        return (
          <article key={game.id}>
            <span className={ended ? "recent-finished" : "recent-active"}>
              {ended ? <Trophy size={21} /> : <Radio size={21} />}
            </span>
            <div>
              <h3>{game.title}</h3>
              <p>
                Game {game.code} ·{" "}
                {ended
                  ? game.status === "closed"
                    ? "Closed"
                    : "Finished"
                  : game.expired
                    ? "Expired"
                    : "Lobby open / in progress"}{" "}
                ·{" "}
                <time dateTime={game.createdAt}>
                  <ClientOnly fallback={formatQuizCreatedAt(game.createdAt)}>
                    {formatQuizCreatedAt(game.createdAt, true)}
                  </ClientOnly>
                </time>
              </p>
            </div>
            {ended ? (
              <Link to="/reports/$id" params={{ id: game.id }}>
                View report
                <ArrowRight size={15} />
              </Link>
            ) : !game.expired ? (
              <Link to="/host/$code" params={{ code: game.code }}>
                Resume hosting
                <ArrowRight size={15} />
              </Link>
            ) : (
              <span className="recent-expired">Start a fresh game</span>
            )}
          </article>
        );
      })}
    </div>
  );
}
