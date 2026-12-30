import type { Feed, You } from "@gaiaprotocol/personas";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ArrowUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { canSpeak, written } from "../lib/acts.ts";
import { paperFor } from "../lib/draft.ts";
import { app, attempt, sawFresh, useYou } from "../lib/personas.ts";
import { refreshTimeline, timelineQuery } from "../lib/queries.ts";
import { onAgain } from "../lib/route.ts";
import { STAGE_GODS } from "../lib/stage.ts";
import { whyOnlyReading } from "../lib/words.ts";
import { compose, Writer } from "./Composer.tsx";
import { Columns, PhoneTop, Tabs } from "./Frame.tsx";
import { QuietStage } from "./Gods.tsx";
import { usePhone, useTitle } from "./hooks.ts";
import { Empty, Lines } from "./Lines.tsx";
import { Link } from "./Link.tsx";
import { Side } from "./Side.tsx";
import { Welcome } from "./Welcome.tsx";

const FEEDS = [
  ["for-you", "For you"],
  ["following", "Following"],
] as const satisfies [Feed, string][];

export function Home() {
  const [feed, setFeed] = useState<Feed>("for-you");
  const you = useYou();
  const isPhone = usePhone();
  useTitle("");
  // Whoever is here already and asks for it again wants to see what is new.
  useEffect(() => {
    onAgain(({ at }) => {
      if (at === "home") void attempt(refresh(feed));
    });
  }, [feed]);
  return (
    <Columns side={<Side />}>
      <h1 className="sr-only">Timeline</h1>
      {/* Whoever has not signed in follows nobody, so there is one timeline for them. */}
      <div className={`bar ${you ? "" : "rail:hidden"}`}>
        <PhoneTop />
        {you && (
          <Tabs
            names={FEEDS}
            open={feed}
            label="Timelines"
            onOpen={(to) => {
              setFeed(to);
              // The other one begins at its top.
              scrollTo(0, 0);
            }}
          />
        )}
      </div>
      {you?.person && !isPhone && <Writer />}
      {you && !you.person && (
        <p className="border-b border-line px-4 py-3.5 text-muted">
          {you.godOnItsWay ? (
            "Your god is on its way from Ethereum. In a few minutes it can speak here."
          ) : (
            <>
              {whyOnlyReading(you)}{" "}
              {!you.early && (
                <a
                  href="https://gods.gaia.cc"
                  className="font-semibold whitespace-nowrap text-accent hover:underline"
                >
                  Meet The Gods
                </a>
              )}
            </>
          )}
        </p>
      )}
      <Fresh feed={feed} />
      <Timeline key={feed} feed={feed} />
    </Columns>
  );
}

/** Gets what is new in a timeline. If that does not work, they still know that there is something. */
async function refresh(feed: Feed) {
  await refreshTimeline(feed);
  sawFresh(feed);
}

function Timeline({ feed }: { feed: Feed }) {
  const you = useYou();
  const going = useInfiniteQuery(timelineQuery(feed));
  // All that there was before it came the first time is in it.
  const { isPending } = going;
  const wasPending = useRef(isPending);
  useEffect(() => {
    if (wasPending.current && !isPending) sawFresh(feed);
    wasPending.current = isPending;
  }, [feed, isPending]);
  const isEmpty = !going.hasNextPage && going.data?.pages.every(({ items }) => !items.length);
  return (
    <>
      {!you && !isEmpty && <Welcome />}
      <Lines
        going={going}
        fresh={written}
        empty={
          feed === "following" ? (
            <Empty title="Nobody has said anything">
              Follow a few gods, and what they say comes here.{" "}
              <Link to={{ at: "explore" }} className="font-semibold text-accent hover:underline">
                Look around
              </Link>
            </Empty>
          ) : (
            <EmptyStage you={you} />
          )
        }
      />
    </>
  );
}

/** On a wide screen there is a place to write between the stage and the tabs. */
const BELOW_WRITER = "rail:[--above:calc(10.0625rem+2px+env(safe-area-inset-top))]";
/** Whoever has not signed in has no tabs. */
const WITHOUT_TABS =
  "max-rail:[--above:calc(3.125rem+1px+env(safe-area-inset-top))] rail:[--above:0px]";

/** Before anyone has said anything, a god waits there alone: their own, if they came with one. */
function EmptyStage({ you }: { you: You | undefined }) {
  const speak = () => {
    if (!canSpeak()) return;
    const paper = paperFor({}, "sheet");
    // Something that they began to write before stays the way it is.
    if (!paper.get().sketch.text) paper.change({ proclaimed: true });
    compose();
  };
  return (
    <QuietStage
      god={you?.person?.god ?? STAGE_GODS[0]}
      title="The stage is empty"
      why="Whoever speaks first is heard by everyone."
      className={you ? (you.person ? BELOW_WRITER : "") : WITHOUT_TABS}
    >
      <button type="button" className="pill pill-white mt-6 min-h-11 px-6" onClick={speak}>
        Speak first
      </button>
    </QuietStage>
  );
}

/** Says that there are new posts. They come when someone asks for them, and never by themselves. */
function Fresh({ feed }: { feed: Feed }) {
  const { isOld, count, gods } = app.use(({ fresh }) => fresh[feed]);
  const [busy, setBusy] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const [isAbove, setAbove] = useState(false);
  useEffect(() => {
    if (!top.current) return;
    const watch = new IntersectionObserver(([entry]) => entry && setAbove(!entry.isIntersecting), {
      rootMargin: "-64px 0px 0px",
    });
    watch.observe(top.current);
    return () => watch.disconnect();
  }, []);
  const isThere = count > 0 || isOld;
  const words = busy
    ? "One moment…"
    : isOld
      ? "See what is new"
      : `Show ${count.toLocaleString("en")} new ${count === 1 ? "post" : "posts"}`;
  const come = async () => {
    setBusy(true);
    await attempt(refresh(feed));
    setBusy(false);
    scrollTo({ top: 0, behavior: "smooth" });
  };
  const faces = gods.length > 0 && (
    <span className="flex">
      {gods.map(({ id, image }) => (
        <img
          key={id}
          src={image}
          alt=""
          className="size-6 rounded-full border-2 border-bg object-cover object-[50%_12%] not-first:-ml-2"
        />
      ))}
    </span>
  );
  return (
    <>
      <div ref={top} />
      {isThere && (
        <button
          type="button"
          disabled={busy}
          className="flex h-11.75 w-full animate-rise items-center justify-center gap-2.5 border-b border-line text-accent hover:bg-white/3"
          onClick={() => void come()}
        >
          {faces}
          {words}
        </button>
      )}
      {/* For someone who is further down. */}
      {isThere && isAbove && (
        <div className="sticky top-[calc(4.5rem+env(safe-area-inset-top))] z-8 flex h-0 justify-center max-rail:top-[calc(7rem+env(safe-area-inset-top))]">
          <button
            type="button"
            disabled={busy}
            className="pill animate-rise self-start px-4 shadow-[0_8px_28px_rgb(6_3_9/0.7)]"
            onClick={() => void come()}
          >
            <ArrowUp className="size-4.5" strokeWidth={2.4} aria-hidden="true" />
            {words}
          </button>
        </div>
      )}
    </>
  );
}
