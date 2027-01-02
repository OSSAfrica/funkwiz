import { useState, type CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";

export const answerShapes = ["▲", "◆", "●", "■"];
export const sampleQuestions = [
  {
    text: "Which river flows through Cairo?",
    options: ["Niger", "Nile", "Congo", "Zambezi"],
    answer: 1,
    note: "The Nile runs north through Cairo to the Mediterranean Sea.",
  },
  {
    text: "Mangoes cost ₦200 for 3. How much do 12 cost?",
    options: ["₦600", "₦2,400", "₦800", "₦1,200"],
    answer: 2,
    note: "12 mangoes make 4 groups of 3, and 4 × ₦200 is ₦800.",
  },
  {
    text: "Which is the highest mountain in Africa?",
    options: ["Kilimanjaro", "Mount Kenya", "Table Mountain", "Ras Dashen"],
    answer: 0,
    note: "Kilimanjaro, in Tanzania, rises 5,895 metres above sea level.",
  },
];

/** A real question to try, in the same colours and shapes as a live game. */
export function SampleQuestion() {
  const hydrated = useHydrated();
  const [index, setIndex] = useState(0);
  const [chosen, setChosen] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const question = sampleQuestions[index];
  const answered = chosen !== null;
  const right = chosen === question.answer;
  const last = index === sampleQuestions.length - 1;

  function choose(option: number) {
    setChosen(option);
    if (option === question.answer) setScore(score + 1);
  }
  function next() {
    setIndex(last ? 0 : index + 1);
    if (last) setScore(0);
    setChosen(null);
  }

  return (
    <section className="landing-sample" aria-label="Try a sample question">
      <div className="landing-sample-top">
        <span>Your turn. Try one.</span>
        <span>
          {index + 1} of {sampleQuestions.length}
        </span>
      </div>
      <h2 key={`question-${index}`}>{question.text}</h2>
      <div className="landing-answers" key={`answers-${index}`}>
        {question.options.map((option, position) => (
          <button
            key={option}
            type="button"
            className={cn(
              "live-answer",
              `answer-${position}`,
              answered &&
                (position === question.answer
                  ? "landing-right"
                  : "landing-faded"),
              position === chosen && !right && "landing-wrong",
            )}
            style={{ "--i": position } as CSSProperties}
            disabled={!hydrated || answered}
            onClick={() => choose(position)}
          >
            <span className="answer-shape" aria-hidden="true">
              {answerShapes[position]}
            </span>
            <span>{option}</span>
            {answered && position === question.answer && (
              <Check size={20} aria-label="Correct answer" />
            )}
            {answered && position === chosen && !right && (
              <X size={20} aria-label="Your answer" />
            )}
            {right && position === chosen && (
              <span className="landing-burst" aria-hidden="true">
                {[...answerShapes, ...answerShapes].map((shape, spark) => (
                  <i key={spark} style={{ "--i": spark } as CSSProperties}>
                    {shape}
                  </i>
                ))}
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="landing-sample-result">
        <p role="status">
          {answered ? (
            <>
              <strong>{right ? "Correct!" : "Not quite."}</strong>{" "}
              {question.note}
              {last && (
                <>
                  {" "}
                  You got {score} of {sampleQuestions.length}.
                </>
              )}
            </>
          ) : (
            "Pick an answer, just like your students would."
          )}
        </p>
        {answered && (
          <div className="landing-sample-next">
            {last && (
              <Button asChild>
                <Link to="/login" search={{ create: true }}>
                  Make your own quiz
                </Link>
              </Button>
            )}
            <Button variant="outline" onClick={next}>
              {last ? (
                <>
                  <RotateCcw size={16} /> Play again
                </>
              ) : (
                <>
                  Next question <ArrowRight size={16} />
                </>
              )}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
