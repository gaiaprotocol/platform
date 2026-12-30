import { viewOfEyes } from "@gaiaprotocol/god-player";
import { askToComeIn } from "../lib/acts.ts";
import type { Aim } from "../lib/living.ts";
import { STAGE_GODS } from "../lib/stage.ts";
import { Eyes } from "./Gods.tsx";

/** The god looks at the words beside it, and half of its mask lies under them. */
const BESIDE_WORDS: Aim = (kind, box) =>
  viewOfEyes(kind, box, { width: (box.width / box.height) * 430, across: 0.27, down: 0.46 });

/** Above the timeline of whoever has not signed in: what this is, and the way in. */
export const Welcome = () => (
  <Eyes
    god={STAGE_GODS[0]}
    aim={BESIDE_WORDS}
    className="@container h-50 border-b border-line rail:h-66"
  >
    <span className="absolute inset-0 z-1 bg-linear-to-l from-[rgb(20_7_34/0.84)] via-[rgb(20_7_34/0.5)] via-45% to-transparent to-68%" />
    <div className="absolute inset-y-0 right-4 left-[48%] z-2 grid content-center justify-items-start">
      {/* "Speak through" is 7.7 times as wide as its letters are tall, and fills its line. */}
      <h2 className="font-display text-[min(2.25rem,(52cqw-1rem)/7.8)] leading-[0.98] font-semibold tracking-[-0.035em]">
        Speak through your god
      </h2>
      <p className="mt-2 text-sm leading-snug text-balance text-[#eadff5] rail:mt-3 rail:text-base">
        <span className="block">Anyone can read.</span> To speak, you need a god.
      </p>
      <button
        type="button"
        className="pill pill-white mt-3 rail:mt-4.5 wide:hidden"
        onClick={askToComeIn}
      >
        Connect wallet
      </button>
      {/* The menu on the left says that already where it has room for words. */}
      <a href="https://gods.gaia.cc" className="pill pill-white mt-4.5 max-wide:hidden">
        Meet The Gods
      </a>
    </div>
  </Eyes>
);
