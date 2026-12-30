import type { Face as Alive } from "@gaiaprotocol/god-player";
import { viewOfEyes } from "@gaiaprotocol/god-player";
import type { God, Start, You } from "@gaiaprotocol/personas";
import { type PointerEvent, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import logo from "../assets/logo.svg";
import { askToComeIn } from "../lib/acts.ts";
import { type Aim, useAlive } from "../lib/living.ts";
import { app, liftMask, putMaskOn, sayWhy, signOut } from "../lib/personas.ts";
import { STAGE_GODS } from "../lib/stage.ts";
import { nameOf, whyOnlyReading } from "../lib/words.ts";
import { Face } from "./Gods.tsx";
import { useMedia, useTitle } from "./hooks.ts";
import { closeSheet, openSheet, Question } from "./Sheet.tsx";
import { Legal } from "./Side.tsx";

/** When the words stand beside the god, and not over it: `beside` in global.css. */
const BESIDE = "(min-width: 861px), (min-width: 601px) and (max-height: 640px)";

const onStage: Aim = (kind, box) => {
  const shape = box.width / box.height;
  return matchMedia(BESIDE).matches
    ? viewOfEyes(kind, box, { width: Math.max(860, shape * 620), across: 0.36, down: 0.42 })
    : viewOfEyes(kind, box, { width: Math.max(470, shape * 780), across: 0.5, down: 0.27 });
};

/** A god over the whole screen, with the mask on. */
function OnStage({ god, hold }: { god: God; hold: RefObject<Alive | undefined> }) {
  const { canvas, face, isDrawn } = useAlive(god, onStage, { masked: true, still: true });
  useEffect(() => {
    hold.current = face.current;
  });
  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      className={`absolute inset-0 size-full transition-opacity duration-800 ${isDrawn ? "" : "opacity-0"}`}
    />
  );
}

/**
 * What everyone sees first. Nothing that people wrote is behind it: it comes from the server only
 * after someone has lifted the mask.
 */
export function Front() {
  const start = app.use((now) => now.start);
  const [god, setGod] = useState(STAGE_GODS[0]);
  /** The one before stays until the new one covers it. */
  const [last, setLast] = useState<God>();
  const [isOpen, setOpen] = useState(false);
  const face = useRef<Alive>(undefined);
  const words = useRef<HTMLDivElement>(null);
  useTitle("");

  const held = useCallback((amount: number) => {
    // It starts slowly and ends slowly, like a hand.
    face.current?.lift(amount * amount * (3 - 2 * amount));
    words.current?.style.setProperty("opacity", String(1 - amount * 0.55));
  }, []);
  const [tries, setTries] = useState(0);
  const lift = async () => {
    setOpen(true);
    try {
      await liftMask();
    } catch (error) {
      setOpen(false);
      held(0);
      // With a new button, they can hold it once more.
      setTries((times) => times + 1);
      sayWhy(error);
    }
  };

  const canLift = Boolean(start?.open && start.reading && start.liftable);
  const gone = `transition-opacity duration-300 ${isOpen ? "opacity-0" : ""}`;
  return (
    <main className="fixed inset-0 overflow-hidden">
      {[last, god].map(
        (one) =>
          one && (
            <OnStage key={one.id} god={one} hold={one === god ? face : { current: undefined }} />
          ),
      )}
      <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(transparent_20%,rgb(8_6_11/0.74)_47%,rgb(8_6_11/0.92)_62%,#08060b_75%)] beside:hidden" />
      <div
        ref={words}
        className="absolute inset-x-5 bottom-[max(1.25rem,env(safe-area-inset-bottom))] beside:inset-y-0 beside:right-12 beside:left-[56%] flat:right-[max(1.25rem,env(safe-area-inset-right))] flat:left-1/2"
      >
        <div className={`h-full flat:flex flat:flex-col flat:justify-center ${gone}`}>
          <p className="mb-3 flex items-center gap-2.5 font-display text-[1.1875rem] font-semibold tracking-[0.01em] beside:absolute beside:top-9 beside:gap-3.25 beside:text-[1.4375rem] flat:fixed flat:top-4 flat:left-[max(1.25rem,env(safe-area-inset-left))] flat:mb-0 flat:gap-2.5 flat:text-[1.1875rem]">
            <img
              src={logo.src}
              alt=""
              width="547"
              height="817"
              className="h-9 w-auto beside:h-11.5 flat:h-9"
            />
            Personas
          </p>
          <section className="beside:absolute beside:top-1/2 beside:-translate-y-1/2 flat:static flat:translate-y-0">
            {/* "Speak through" is 7.7 times as wide as its letters are tall, and fills its line. */}
            <h1 className="max-w-[8em] font-display text-[min(4rem,(100vw-2.5rem)/7.8)] leading-[0.98] font-semibold tracking-[-0.035em] beside:text-[min(5.5rem,(44vw-3rem)/7.8,12dvh)] flat:text-[min((50vw-5rem)/7.8,10dvh)]">
              Speak through your god
            </h1>
            <Asking
              key={tries}
              start={start}
              canLift={canLift}
              held={held}
              lift={() => void lift()}
            />
          </section>
          <Legal className="mt-4 text-[#c9b9da]! beside:absolute beside:right-0 beside:bottom-9.5 beside:mt-0 flat:static flat:mt-2.5 flat:text-xs" />
        </div>
      </div>
      <Trio
        chosen={god}
        className={gone}
        onChoose={(next) => {
          if (next === god) return;
          setLast(god);
          setGod(next);
        }}
      />
    </main>
  );
}

/** Three gods to begin with. */
function Trio({
  chosen,
  className,
  onChoose,
}: {
  chosen: God;
  className: string;
  onChoose: (god: God) => void;
}) {
  const hasRoom = useMedia("(min-width: 861px) and (min-height: 641px)");
  return (
    <div
      className={`absolute top-[max(1rem,env(safe-area-inset-top))] right-5 flex gap-2 beside:top-auto beside:right-auto beside:bottom-7.5 beside:left-10 beside:gap-2.75 min-[1241px]:left-[56%] flat:bottom-4 flat:left-[max(1.25rem,env(safe-area-inset-left))] flat:gap-2 ${className}`}
    >
      {STAGE_GODS.map((god) => (
        <button
          key={god.id}
          type="button"
          aria-label={`God #${god.id}`}
          aria-pressed={god === chosen}
          className={`rounded-full transition-opacity duration-200 hover:opacity-100 ${
            god === chosen ? "" : "opacity-62"
          }`}
          onClick={() => onChoose(god)}
        >
          {/* A phone may be on the road, so it only gets the files of the one on stage. */}
          <Face god={god} size={hasRoom ? 50 : 38} asleep={!hasRoom && god !== chosen} />
        </button>
      ))}
    </div>
  );
}

const PARAGRAPH =
  "mt-3.5 mb-5 max-w-88 text-[1.0625rem] leading-[1.45] text-balance text-[#eadff5] beside:mt-6 beside:mb-8.5 beside:text-xl low:mt-4.5 low:mb-6.5 flat:mt-2 flat:mb-3 flat:max-w-none flat:text-[0.9375rem]";
const SMALL =
  "mt-3 max-w-96 text-[0.84375rem] leading-normal text-[#cdbde0] beside:mt-4.5 beside:text-[0.90625rem] flat:mt-2.5 flat:max-w-none flat:text-xs";
const WAYS =
  "grid max-w-110 gap-2.5 beside:max-w-90 beside:gap-3 flat:max-w-none flat:auto-cols-fr flat:grid-flow-col flat:gap-2.5";
const WAY = "h-13.5 text-[1.0625rem] beside:h-14.5 low:h-13.5 flat:h-11 flat:text-sm";
const IN_WORDS =
  "text-[#f1e8fa] underline decoration-[rgb(241_232_250/0.45)] underline-offset-3 hover:decoration-current";

/** What they can do here, in a sentence or two. */
function promiseTo(you: You | undefined, canLift: boolean): string {
  if (you?.person) return `You come in as ${nameOf(you.person)}.`;
  if (you && !you.godOnItsWay) return whyOnlyReading(you);
  if (!you && canLift) return "Anyone can read. To speak, you need a god. Its face becomes yours.";
  return "Your face is a god you hold. Your name is your .gaia name.";
}

/** The ways in, as far as there are any for whoever is here. Reading comes first, and needs nothing. */
function Asking({
  start,
  canLift,
  held,
  lift,
}: {
  start: Start | undefined;
  canLift: boolean;
  held: (amount: number) => void;
  lift: () => void;
}) {
  const you = start?.you;
  if (!start || !start.open || !start.reading) return <Closed start={start} />;
  return (
    <>
      <p className={PARAGRAPH}>{promiseTo(you, canLift)}</p>
      <div className={WAYS}>
        {canLift && <Hold held={held} lift={lift} />}
        {!you && (
          <button
            type="button"
            className={`pill ${canLift ? "pill-line" : "pill-white"} ${WAY}`}
            onClick={askToComeIn}
          >
            Connect wallet
          </button>
        )}
      </div>
      {canLift ? (
        <p className={SMALL}>
          Nothing shows until you lift the mask. Lifting it means you are 18 or older and accept the{" "}
          <a href="/rules/" className={IN_WORDS}>
            rules
          </a>
          .{" "}
          <button
            type="button"
            className={`whitespace-nowrap ${IN_WORDS}`}
            onClick={() => void putMaskOn("left")}
          >
            Never lift it on this browser
          </button>
        </p>
      ) : (
        <p className={SMALL}>
          The mask stays on in this browser, so nothing that people write shows here.
          {!you && " You can still connect your wallet."}
        </p>
      )}
    </>
  );
}

/** Personas is not there for them at the moment. */
function Closed({ start }: { start: Start | undefined }) {
  const you = start?.you;
  const isEarly = start && !start.open;
  return (
    <>
      <p className={PARAGRAPH}>
        {!isEarly
          ? "The stage is dark at the moment. Look again later."
          : you
            ? "The stage is not open for this wallet so far."
            : "The stage is not open so far. A few people can come in already, with their wallet."}
      </p>
      {isEarly && (
        <div className={WAYS}>
          <button
            type="button"
            className={`pill pill-white ${WAY}`}
            onClick={() => (you ? void signOut() : askToComeIn())}
          >
            {you ? "Use another wallet" : "Connect wallet"}
          </button>
          <a href="https://gods.gaia.cc" className={`pill pill-line ${WAY}`}>
            Meet The Gods
          </a>
        </div>
      )}
    </>
  );
}

const HOLD_FOR = 1_100;

/** Shorter than this was a tap, and not someone who changed their mind. */
const TAP = 450;

/**
 * The finger that lifted the mask is still down when the timeline comes up under it. What is there
 * by then is not what they pressed, so nothing is until they press again.
 */
function endThisPress() {
  const stop = (event: MouseEvent) => {
    // One without a pointer comes from the keyboard.
    if (event.detail === 0) return;
    event.preventDefault();
    event.stopPropagation();
  };
  addEventListener("click", stop, true);
  addEventListener("pointerdown", () => removeEventListener("click", stop, true), {
    capture: true,
    once: true,
  });
}

/**
 * The mask comes off for as long as someone holds the button, and goes back on when they let go.
 * So nobody lifts it by accident. Not everyone can hold a button: whoever uses a keyboard, or taps
 * twice, as screen readers do, is asked instead.
 */
function Hold({ held, lift }: { held: (amount: number) => void; lift: () => void }) {
  const [amount, setAmount] = useState(0);
  const now = useRef({ amount: 0, since: 0, frame: 0, isDone: false });

  const step = useCallback(
    (time: number) => {
      const { current: hold } = now;
      hold.amount = hold.since
        ? Math.min(1, (time - hold.since) / HOLD_FOR)
        : Math.max(0, hold.amount - 0.05);
      held(hold.amount);
      setAmount(hold.amount);
      hold.frame = 0;
      if (hold.amount >= 1) {
        hold.isDone = true;
        endThisPress();
        return lift();
      }
      if (hold.since || hold.amount) hold.frame = requestAnimationFrame(step);
    },
    [held, lift],
  );
  const [taps, setTaps] = useState(0);
  const letGo = () => {
    const { current: hold } = now;
    if (hold.since && performance.now() - hold.since < TAP) setTaps((times) => times + 1);
    hold.since = 0;
  };
  const ask = () => openSheet(<LiftIt lift={lift} />);
  useEffect(() => {
    const { current: hold } = now;
    return () => cancelAnimationFrame(hold.frame);
  }, []);

  const press = (event: PointerEvent<HTMLButtonElement>) => {
    const { current: hold } = now;
    if (event.button !== 0 || hold.isDone) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    hold.since = performance.now();
    hold.frame ||= requestAnimationFrame(step);
  };
  return (
    <button
      type="button"
      className={`pressable relative overflow-hidden rounded-full bg-fg font-bold ${WAY}`}
      onPointerDown={press}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onContextMenu={(event) => event.preventDefault()}
      onClick={({ detail }) => {
        // A click without a pointer comes from the keyboard, or from what reads the page aloud.
        if (detail === 0 || taps > 1) ask();
      }}
    >
      <span
        className="absolute inset-0 origin-left bg-action"
        style={{ scale: `${amount} 1` }}
        aria-hidden="true"
      />
      {/* The words turn white where the color has come behind them. */}
      <span
        className="relative grid size-full place-items-center bg-clip-text text-transparent"
        style={{
          backgroundImage: `linear-gradient(90deg, #fff ${amount * 100}%, var(--color-ink) 0)`,
        }}
      >
        {taps ? "Keep holding" : "Hold to lift the mask"}
      </span>
    </button>
  );
}

const LiftIt = ({ lift }: { lift: () => void }) => (
  <Question
    title="Lift the mask?"
    yes="Lift it"
    no="Leave it on"
    onYes={() => {
      closeSheet();
      lift();
    }}
  >
    Then this browser gets what people write here, for 30 days or until you put the mask on again.
    You have to be 18 or older, and accept the rules.
  </Question>
);
