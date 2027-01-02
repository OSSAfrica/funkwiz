import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Crown,
  FileText,
  PartyPopper,
  Plus,
  Presentation,
  School,
  Smartphone,
  Sparkles,
  Trophy,
} from "lucide-react";
import type { CSSProperties } from "react";
import { LiveBrand } from "@/components/live/live-common";
import { Button } from "@/components/ui/button";
import { answerShapes, SampleQuestion } from "./sample-question";
import { GameScreens } from "./game-screens";
import { useLandingMotion } from "./use-landing-motion";

const source = "https://github.com/OSSAfrica/funkwiz";
const podium = [
  { name: "Kofi", points: "8,900", place: 2 },
  { name: "Amara", points: "9,400", place: 1 },
  { name: "Zuri", points: "8,100", place: 3 },
];
const results = [
  { label: "Question 1", correct: 92 },
  { label: "Question 2", correct: 76 },
  { label: "Question 3", correct: 41 },
];
/** The order in which one group of artwork arrives. */
const order = (index: number) => ({ "--i": index }) as CSSProperties;
const faqs = [
  {
    question: "Is Funkwiz free?",
    answer:
      "Yes, it is free to use. AI quiz drafts have a daily limit so there is enough to go round.",
  },
  {
    question: "Do students need an account?",
    answer:
      "No. They enter the game code, choose a nickname and play. Only the teacher signs in.",
  },
  {
    question: "What does my class need?",
    answer:
      "A phone, tablet or laptop with a web browser and an internet connection for each player. There is nothing to install.",
  },
  {
    question: "Can I use it outside a school?",
    answer:
      "Yes. Trainers, clubs, study groups and community events can host games in the same way.",
  },
  {
    question: "Can my whole school use it?",
    answer:
      "Yes. Create a free account, then add your school or organization. You can invite colleagues, share quizzes with them and choose who manages the team. Students still join without accounts.",
  },
  {
    question: "Can our school run its own copy?",
    answer:
      "Yes. Funkwiz is open source, and the guide on GitHub shows how to set it up on your own account.",
  },
];

function CreateAccount({ children }: { children: string }) {
  return (
    <Button asChild className="landing-cta">
      <Link to="/login" search={{ create: true }}>
        {children} <ArrowRight size={18} />
      </Link>
    </Button>
  );
}

export function LandingPage({ operator }: { operator: string | null }) {
  const motion = useLandingMotion();
  return (
    <div className="landing" ref={motion}>
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <header className="landing-header">
        <div className="landing-wrap">
          <LiveBrand />
          <nav aria-label="Main">
            <a href="#how" className="landing-wide">
              How it works
            </a>
            <a href="#who" className="landing-wide">
              Who it’s for
            </a>
            <Link to="/login" search={{}}>
              Sign in
            </Link>
            <Link to="/join" search={{}} className="landing-join">
              Join a game
            </Link>
          </nav>
        </div>
      </header>
      <main id="main">
        <section className="landing-hero" data-pointer>
          <div className="landing-shapes" aria-hidden="true">
            {answerShapes.map((shape, index) => (
              <span key={shape} className={`shape-${index}`}>
                <i style={order(index)}>{shape}</i>
              </span>
            ))}
          </div>
          <div className="landing-wrap">
            <div className="landing-hero-copy">
              <h1>
                Great questions start with{" "}
                <span>
                  you.
                  <svg viewBox="0 0 120 12" aria-hidden="true">
                    <path d="M3 8C26 2 52 3 72 6s32 3 45-2" pathLength="1" />
                  </svg>
                </span>
              </h1>
              <p>
                Turn any lesson into a live quiz your whole class can play from
                their own devices. Free to use, and students never need an
                account.
              </p>
              <div className="landing-actions">
                <CreateAccount>Create a free account</CreateAccount>
              </div>
              <p className="landing-hero-note">
                Got a game code?{" "}
                <Link to="/join" search={{}}>
                  Join your class
                </Link>
                <br />
                Here for your whole team?{" "}
                <Link
                  to="/login"
                  search={{ create: true, next: "/new-organization" }}
                >
                  Set up a school or organization
                </Link>
              </p>
            </div>
            <SampleQuestion />
          </div>
        </section>

        <section className="landing-section" id="how">
          <div className="landing-wrap">
            <h2>From idea to game in three steps.</h2>
            <ol className="landing-steps">
              <li>
                <div
                  className="landing-step-art art-gold"
                  aria-hidden="true"
                  data-reveal
                >
                  <span className="landing-chip" style={order(0)}>
                    Rivers of Africa
                  </span>
                  <span className="landing-chip" style={order(1)}>
                    10 questions
                  </span>
                  <span className="landing-chip chip-add" style={order(2)}>
                    <Plus size={15} /> Add a question
                  </span>
                </div>
                <h3>Make a quiz</h3>
                <p>
                  Write your own questions, import them, or let AI draft them
                  from your topic.
                </p>
              </li>
              <li>
                <div
                  className="landing-step-art art-lilac"
                  aria-hidden="true"
                  data-reveal
                >
                  <span className="landing-code">
                    {[..."482 613"].map((digit, index) => (
                      <i key={index} style={order(index)}>
                        {digit}
                      </i>
                    ))}
                  </span>
                </div>
                <h3>Share the code</h3>
                <p>
                  Show the six-digit code or QR code. Students type a nickname
                  and they are in.
                </p>
              </li>
              <li>
                <div
                  className="landing-step-art art-sage"
                  aria-hidden="true"
                  data-reveal
                >
                  {answerShapes.map((shape, index) => (
                    <span
                      key={shape}
                      className={`landing-tile answer-${index}`}
                      style={order(index)}
                    >
                      {shape}
                    </span>
                  ))}
                </div>
                <h3>Play together</h3>
                <p>
                  You set the pace. Everyone answers, then you talk it through
                  before moving on.
                </p>
              </li>
            </ol>
          </div>
        </section>

        <section className="landing-section landing-game">
          <div className="landing-wrap">
            <div className="landing-game-copy">
              <h2>One question. Every student.</h2>
              <p>
                Put the question on the big screen while students answer on
                their phones. Even the quiet ones get a say.
              </p>
            </div>
            <GameScreens />
            <div className="landing-podium-row">
              <ol
                className="landing-podium"
                aria-label="Example final podium"
                data-reveal
              >
                {podium.map((player) => (
                  <li
                    key={player.name}
                    className={`place-${player.place}`}
                    style={order(3 - player.place)}
                  >
                    {player.place === 1 ? (
                      <Crown size={24} aria-hidden="true" />
                    ) : (
                      <Trophy size={20} aria-hidden="true" />
                    )}
                    <strong>{player.name}</strong>
                    <span>{player.points} points</span>
                    <b>#{player.place}</b>
                  </li>
                ))}
              </ol>
              <div>
                <h3>Then a proper finish.</h3>
                <p>
                  End on a podium with music and confetti. Students can save a
                  result card to show at home.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="landing-section landing-who" id="who">
          <div className="landing-wrap">
            <h2>Made for everyone in the room.</h2>
            <ul>
              <li>
                <Presentation size={30} aria-hidden="true" />
                <h3>Teachers</h3>
                <p>
                  Make a quiz, host it live and see what your class understood.
                </p>
                <Link to="/login" search={{ create: true }}>
                  Create a free account <ArrowRight size={17} />
                </Link>
              </li>
              <li>
                <Smartphone size={30} aria-hidden="true" />
                <h3>Students</h3>
                <p>
                  Type the code, pick a nickname and play. No account, nothing
                  to install.
                </p>
                <Link to="/join" search={{}}>
                  Join a game <ArrowRight size={17} />
                </Link>
              </li>
              <li>
                <School size={30} aria-hidden="true" />
                <h3>Schools and organizations</h3>
                <p>
                  Bring your staff together, share quizzes and choose who
                  manages the team.
                </p>
                <Link
                  to="/login"
                  search={{ create: true, next: "/new-organization" }}
                >
                  Set up your team <ArrowRight size={17} />
                </Link>
              </li>
              <li>
                <PartyPopper size={30} aria-hidden="true" />
                <h3>Clubs, trainers and events</h3>
                <p>
                  Warm up a workshop, run a quiz night or test what a study
                  group remembers.
                </p>
                <Link to="/login" search={{ create: true }}>
                  Host your first quiz <ArrowRight size={17} />
                </Link>
              </li>
            </ul>
          </div>
        </section>

        <section className="landing-section" id="teachers">
          <div className="landing-wrap">
            <h2>Less prep. A clearer picture.</h2>
            <div className="landing-features">
              <article className="feature-ai">
                <div>
                  <h3>
                    <Sparkles size={22} aria-hidden="true" /> Start from your
                    own notes
                  </h3>
                  <p>
                    Give AI a topic, your text or a photo of the page. It drafts
                    the questions. You check, edit and decide what your class
                    sees.
                  </p>
                </div>
                <div className="landing-draft" aria-hidden="true" data-reveal>
                  <span>
                    <FileText size={17} /> Water cycle, Year 7
                  </span>
                  <p style={order(0)}>What turns water vapour into clouds?</p>
                  <p style={order(1)}>
                    Which process returns water to the sea?
                  </p>
                  <p style={order(2)}>Why do puddles disappear on a hot day?</p>
                </div>
              </article>
              <article className="feature-report">
                <h3>See what to teach next</h3>
                <p>
                  Every game leaves a report, so you can spot the questions that
                  tripped people up.
                </p>
                <ul
                  aria-label="Example report: share of correct answers"
                  data-reveal
                >
                  {results.map((row, index) => (
                    <li key={row.label} style={order(index)}>
                      <span>{row.label}</span>
                      <span className="landing-bar" aria-hidden="true">
                        <i style={{ width: `${row.correct}%` }} />
                      </span>
                      <strong>{row.correct}%</strong>
                    </li>
                  ))}
                </ul>
              </article>
              <article className="feature-team">
                <h3>Share with colleagues</h3>
                <p>
                  Invite other teachers to your workspace and share the quizzes
                  you choose. Your drafts stay private.
                </p>
              </article>
            </div>
          </div>
        </section>

        <section className="landing-section landing-trust">
          <div className="landing-wrap">
            <div>
              <h2>Built in the open, by OSSAfrica.</h2>
              <p>
                Funkwiz is open source. Anyone can read the code, suggest an
                improvement or run their own copy.
              </p>
              <a href={source} className="landing-link">
                See the code on GitHub
              </a>
            </div>
            <dl>
              <div>
                <dt>No student accounts</dt>
                <dd>A nickname is all it takes to play.</dd>
              </div>
              <div>
                <dt>Your work stays yours</dt>
                <dd>
                  Delete a report, or your whole account, when you choose.
                </dd>
              </div>
              <div>
                <dt>Free to use</dt>
                <dd>No card needed to sign up.</dd>
              </div>
            </dl>
          </div>
        </section>

        <section className="landing-section landing-faq">
          <div className="landing-wrap">
            <h2>Good questions, answered.</h2>
            <div>
              {faqs.map((faq) => (
                <details key={faq.question}>
                  <summary>
                    {faq.question} <Plus size={20} aria-hidden="true" />
                  </summary>
                  <p>{faq.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="landing-final" data-reveal>
          <div className="landing-final-shapes" aria-hidden="true">
            {answerShapes.map((shape, index) => (
              <i key={shape} className={`shape-${index}`} style={order(index)}>
                {shape}
              </i>
            ))}
          </div>
          <div className="landing-wrap">
            <h2>What will you ask first?</h2>
            <CreateAccount>Create a free account</CreateAccount>
          </div>
        </section>
      </main>
      <footer className="landing-footer">
        <div className="landing-wrap">
          <LiveBrand />
          <nav aria-label="More">
            <Link to="/help">Help</Link>
            <Link to="/privacy">Privacy</Link>
            <Link to="/terms">Terms</Link>
            <a href={source}>GitHub</a>
          </nav>
          {operator && <p>This service is run by {operator}.</p>}
        </div>
      </footer>
    </div>
  );
}
