import {
  Anchor,
  Atom,
  BookOpen,
  Brush,
  Calculator,
  Castle,
  Compass,
  Dna,
  Drum,
  Dumbbell,
  Feather,
  Fish,
  FlaskConical,
  Flower2,
  Frame,
  Globe2,
  Guitar,
  Hourglass,
  Landmark,
  Leaf,
  Library,
  Lightbulb,
  Map,
  Medal,
  Microscope,
  Moon,
  Plane,
  Music,
  Orbit,
  Palette,
  PartyPopper,
  Pi,
  Piano,
  Puzzle,
  Quote,
  Rocket,
  Scissors,
  Scroll,
  Shapes,
  Shell,
  Sigma,
  Sparkles,
  Sprout,
  Star,
  Telescope,
  TreePine,
  Trophy,
  Volleyball,
  Waves,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { artSeed, type Cover } from "@/lib/quiz";
import { cn } from "@/lib/utils";

const themes: Record<Cover, { icons: LucideIcon[]; stickers: string[] }> = {
  space: {
    icons: [Orbit, Rocket, Telescope, Moon],
    stickers: ["STAY CURIOUS", "BLAST OFF", "LOOK UP"],
  },
  nature: {
    icons: [Leaf, Sprout, TreePine, Flower2],
    stickers: ["GROW YOUR MIND", "GO WILD", "LOOK CLOSER"],
  },
  world: {
    icons: [Globe2, Map, Compass, Plane],
    stickers: ["GO EXPLORE", "WHERE NEXT?", "BIG WORLD"],
  },
  confetti: {
    icons: [Zap, PartyPopper, Puzzle, Lightbulb],
    stickers: ["LET’S PLAY", "GAME ON", "BRIGHT IDEA"],
  },
  science: {
    icons: [FlaskConical, Atom, Microscope, Dna],
    stickers: ["TEST IT OUT", "WHAT IF?", "EUREKA"],
  },
  numbers: {
    icons: [Calculator, Shapes, Pi, Sigma],
    stickers: ["DO THE MATH", "IT ADDS UP", "COUNT ON IT"],
  },
  stories: {
    icons: [BookOpen, Feather, Quote, Library],
    stickers: ["TURN THE PAGE", "ONCE UPON…", "PLOT TWIST"],
  },
  music: {
    icons: [Music, Piano, Drum, Guitar],
    stickers: ["TURN IT UP", "FEEL THE BEAT", "ENCORE"],
  },
  art: {
    icons: [Palette, Brush, Scissors, Frame],
    stickers: ["MAKE A MESS", "THINK IN COLOR", "CREATE"],
  },
  sport: {
    icons: [Trophy, Medal, Volleyball, Dumbbell],
    stickers: ["GAME FACE", "GO FOR GOLD", "TEAM UP"],
  },
  history: {
    icons: [Landmark, Hourglass, Scroll, Castle],
    stickers: ["BACK IN TIME", "LONG AGO", "WHO KNEW?"],
  },
  ocean: {
    icons: [Fish, Waves, Shell, Anchor],
    stickers: ["DIVE IN", "MAKE WAVES", "GO DEEPER"],
  },
};
const patterns = ["orbits", "waves", "dots", "rays", "confetti"];
const tones = ["tone-base", "tone-cool", "tone-warm"];

/** The same quiz always looks the same; its seed varies everything but the theme. */
export function QuizArt({
  cover,
  seed,
  className,
}: {
  cover: Cover;
  seed: string;
  className?: string;
}) {
  const theme = themes[cover] ?? themes.confetti;
  const pick = <T,>(name: string, options: T[]) =>
    options[artSeed(`${name}:${seed}`) % options.length];
  const Icon = pick("icon", theme.icons);
  return (
    <div
      className={cn(
        "quiz-art",
        `art-${cover}`,
        `art-pattern-${pick("pattern", patterns)}`,
        `art-${pick("tone", tones)}`,
        className,
      )}
      aria-hidden="true"
    >
      <span className="art-orbit orbit-one" />
      <span className="art-orbit orbit-two" />
      <Star className="art-star star-one" size={20} fill="currentColor" />
      <Sparkles className="art-star star-two" size={27} />
      <span className="art-dot dot-one" />
      <span className="art-dot dot-two" />
      <div
        className="art-main"
        style={{ transform: `rotate(${pick("tilt", [-16, -9, 8, 14])}deg)` }}
      >
        <Icon size={94} strokeWidth={1.45} />
      </div>
      <span className="art-sticker">{pick("sticker", theme.stickers)}</span>
    </div>
  );
}

/** The theme's first icon, for choosing a cover. */
export function CoverIcon({ cover }: { cover: Cover }) {
  const Icon = themes[cover].icons[0];
  return <Icon size={20} aria-hidden="true" />;
}

export function HeroArt() {
  return (
    <div className="hero-art" aria-hidden="true">
      <Sparkles className="hero-spark" size={37} />
      <span className="hero-doodle">✳</span>
      <div className="hero-card card-back" />
      <div className="hero-card card-front">
        <div className="hero-card-top">
          <span>QUESTION 01</span>
          <span>20s</span>
        </div>
        <div className="hero-atom">
          <Atom size={48} strokeWidth={1.5} />
        </div>
        <p>
          Ready for a little
          <br />
          brain power?
        </p>
        <div className="hero-answers">
          <span>▲</span>
          <span>◆</span>
          <span>●</span>
          <span>■</span>
        </div>
      </div>
      <div className="hero-burst">
        <Zap size={27} fill="currentColor" />
      </div>
      <span className="hero-caption">big curiosity. bigger smiles.</span>
    </div>
  );
}
