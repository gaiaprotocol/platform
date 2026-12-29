import { Menu } from "@base-ui/react/menu";
import type { Post } from "@gaiaprotocol/personas";
import { Bookmark, MessageCircle, Repeat2, Share } from "lucide-react";
import { type ComponentType, type ReactNode, type SVGProps, useState } from "react";
import { canSpeak, mark, share } from "../lib/acts.ts";
import { pathOf } from "../lib/route.ts";
import { count as counted, short } from "../lib/words.ts";
import { answer } from "./Composer.tsx";
import { Laurel } from "./icons.tsx";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

interface Look {
  icon: Icon;
  count?: number;
  large?: boolean;
  /** How the icon looks once someone has done it. */
  done?: string | false | undefined;
}

const ROUND = "relative grid size-9 place-items-center rounded-full transition-colors duration-150";

function Inner({ icon: Icon, count, large, done, tint }: Look & { tint: string }) {
  return (
    <>
      <span className={`${ROUND} ${tint}`}>
        <Icon
          className={`${large ? "size-5.5" : "size-4.75"} ${done || ""}`}
          strokeWidth={1.8}
          aria-hidden="true"
        />
      </span>
      {count !== undefined && <span className="tabular-nums">{count ? short(count) : ""}</span>}
    </>
  );
}

const ACT = "group relative flex h-9 w-fit items-center";
const PURPLE = "group-hover:bg-action/20";

/** What the menu of an encore is about. */
export const encores = Menu.createHandle<Post>();

const LEAVES = Array.from({ length: 10 }, (_, n) => {
  const turn = (n / 10) * 2 * Math.PI;
  const far = 24 + (n % 3) * 8;
  return {
    "--x": `${Math.cos(turn) * far}px`,
    "--y": `${Math.sin(turn) * far}px`,
    "--turn": `${n * 36 + 200}deg`,
  };
});

/** Answer, encore, laurel, bookmark and share. */
export function Acts({ post, large = false }: { post: Post; large?: boolean }) {
  const { code, yours = {}, replies, encores: passedOn, laurels, by, answerable } = post;
  return (
    <div
      className="mt-1.75 -ml-2.25 grid grid-cols-[repeat(3,1fr)_auto_auto] text-[0.84375rem] text-muted"
      onClick={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className={`${ACT} hover:text-accent disabled:opacity-45`}
        aria-label={`Answer. ${counted(replies, "answer")}`}
        title={answerable ? "Answer" : "You cannot answer this post"}
        disabled={!answerable}
        onClick={() => canSpeak() && answer(code)}
      >
        <Inner icon={MessageCircle as Icon} count={replies} large={large} tint={PURPLE} />
      </button>
      <Menu.Trigger
        handle={encores}
        payload={post}
        className={`${ACT} hover:text-green ${yours.encore ? "text-green" : ""}`}
        aria-label={`Encore. ${counted(passedOn, "encore")}`}
        title="Encore"
      >
        <Inner
          icon={Repeat2 as Icon}
          count={passedOn}
          large={large}
          tint="group-hover:bg-green/14"
          done={yours.encore && "animate-spin-once"}
        />
      </Menu.Trigger>
      <GiveLaurel code={code} on={Boolean(yours.laurel)} count={laurels} large={large} by={by.id} />
      <button
        type="button"
        className={`${ACT} hover:text-accent ${yours.bookmark ? "text-accent" : ""}`}
        aria-label="Bookmark"
        aria-pressed={Boolean(yours.bookmark)}
        title="Bookmark"
        onClick={() => mark(code, "bookmark", !yours.bookmark)}
      >
        <Inner
          icon={Bookmark as Icon}
          large={large}
          tint={PURPLE}
          done={yours.bookmark && "fill-current"}
        />
      </button>
      <button
        type="button"
        // What is drawn of the icon ends where photos do.
        className={`${ACT} -mr-2.75 hover:text-accent`}
        aria-label="Share"
        title="Share"
        onClick={() => void share(pathOf({ at: "post", code }))}
      >
        <Inner icon={Share as Icon} large={large} tint={PURPLE} />
      </button>
    </div>
  );
}

interface GiveLaurelProps {
  code: string;
  on: boolean;
  count: number;
  large: boolean;
  by: number;
}

function GiveLaurel({ code, on, count, large }: GiveLaurelProps): ReactNode {
  /** Grows with every laurel that they give here, so that the leaves fly anew. */
  const [given, setGiven] = useState(0);
  return (
    <button
      type="button"
      className={`${ACT} hover:text-gold ${on ? "text-gold" : ""}`}
      aria-label={`Laurel. ${counted(count, "laurel")}`}
      aria-pressed={on}
      title="Laurel"
      onClick={() => {
        if (mark(code, "laurel", !on) && !on) setGiven((times) => times + 1);
      }}
    >
      <span className={`${ROUND} group-hover:bg-gold/15`}>
        <Laurel
          key={given}
          className={`${large ? "size-6" : "size-5.25"} ${on && given ? "animate-pop" : ""}`}
          strokeWidth={on ? 2.3 : 1.6}
        />
      </span>
      <span className="tabular-nums">{count ? short(count) : ""}</span>
      {on && given > 0 && (
        <span key={`leaves ${given}`} aria-hidden="true">
          {LEAVES.map((style) => (
            <i key={style["--turn"]} className="leaf" style={style as object} />
          ))}
        </span>
      )}
    </button>
  );
}
