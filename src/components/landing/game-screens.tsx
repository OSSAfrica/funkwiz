import { useEffect, useRef, useState } from "react";
import { Check, Users } from "lucide-react";
import { LiveBrand } from "@/components/live/live-common";
import { cn } from "@/lib/utils";
import { answerShapes, sampleQuestions } from "./sample-question";

const players = 24;
/** When Amara answers, as the count of answers climbs. */
const amarasTurn = 15;

/** One question on two screens. Once in view, the class answers it. */
export function GameScreens() {
  const question = sampleQuestions[0];
  const screens = useRef<HTMLDivElement>(null);
  const [answers, setAnswers] = useState(21);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const element = screens.current;
    if (!element || matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;
    let timer: ReturnType<typeof setTimeout>;
    const answer = (count: number) => {
      setAnswers(count);
      // Quick at first, then the last few take their time.
      if (count < players)
        timer = setTimeout(answer, 60 + count * count * 0.7, count + 1);
    };
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        seen.disconnect();
        setLive(true);
        answer(0);
      },
      { threshold: 0.4 },
    );
    seen.observe(element);
    return () => {
      seen.disconnect();
      clearTimeout(timer);
    };
  }, []);
  const picked = live && answers >= amarasTurn;
  return (
    <div
      ref={screens}
      className={cn("landing-screens", picked && "is-picked")}
      role="img"
      aria-label="A question on the teacher’s screen, with the same four answers on a student’s phone."
    >
      <div className="landing-screen">
        <div className="landing-screen-bar">
          <LiveBrand />
          <span>
            GAME <strong>482613</strong>
          </span>
        </div>
        <div className="landing-screen-body">
          <div className="landing-screen-meta">
            <span>Question 1 of 10</span>
            <span>
              <Users size={15} />
              <b key={live ? answers : "still"} className={live ? "tick" : ""}>
                {answers}
              </b>
              / {players} answers in
            </span>
          </div>
          <div className="landing-progress">
            <i style={{ transform: `scaleX(${answers / players})` }} />
          </div>
          <p>{question.text}</p>
          <MiniAnswers options={question.options} />
        </div>
      </div>
      <div className="landing-phone">
        <span>Amara</span>
        <p>{question.text}</p>
        <MiniAnswers options={question.options} />
        <span className="landing-locked">
          <Check size={15} /> Answer in!
        </span>
      </div>
    </div>
  );
}

function MiniAnswers({ options }: { options: string[] }) {
  return (
    <div className="landing-mini-answers">
      {options.map((option, index) => (
        <span key={option} className={`answer-${index}`}>
          <i>{answerShapes[index]}</i> {option}
        </span>
      ))}
    </div>
  );
}
