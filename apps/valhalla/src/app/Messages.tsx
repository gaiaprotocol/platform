import { HALL, KEEP_DAYS, type Room } from "@gaiaprotocol/valhalla";
import { ArrowDown } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import hall from "../assets/hall.webp";
import { arrange, type Item, keyOf, type Look, withWaiting } from "../lib/arrange.ts";
import { messageAt, unreadIn } from "../lib/known.ts";
import { waitingIn } from "../lib/outbox.ts";
import { clearNotices } from "../lib/push.ts";
import { go } from "../lib/route.ts";
import { Store } from "@gaiaprotocol/social/store";
import { app, closeRoom, loadOlder, markRead, say, useKnown } from "../lib/valhalla.ts";
import { count, dayOf, eventOf, lineOf, nameOf } from "../lib/words.ts";
import { Bubble } from "./Bubble.tsx";
import { Face } from "./Face.tsx";
import { useMinutes } from "./hooks.ts";
import { Scroller } from "./Scroller.tsx";

const none: readonly never[] = [];

/** So close to the oldest message that is here, and the ones before it are fetched. */
const AHEAD = 2_000;

/** A message to jump to as soon as its room is open. */
const wanted = new Store<{ aim?: { room: number; seq: number } | undefined }>({});

/** Opens a room at one of its messages. */
export function openAt(room: number, seq: number) {
  wanted.set({ aim: { room, seq } });
  go({ at: "chat", room });
}

const nextFrame = () => new Promise((done) => requestAnimationFrame(done));

const lookAt = ({ read, first }: Room): Look => ({
  since: Date.now(),
  readUpTo: Math.max(read, first),
});

export function Messages({ room }: { room: Room }) {
  const { id } = room;
  const messages = useKnown((known) => known.messages.get(id)) ?? none;
  const me = useKnown((known) => known.me);
  const people = useKnown((known) => known.people);
  const typing = useKnown((known) => known.typing.get(id));
  const outbox = app.use((now) => now.outbox);
  const here = app.use((now) => now.here);
  const aim = wanted.use((now) => now.aim);
  const now = useMinutes();
  const scroller = useRef<Scroller>(null);
  const [isDown, setDown] = useState(true);
  /** Nothing comes before the oldest message that shows. */
  const [isAll, setAll] = useState(false);
  const [looking, setLooking] = useState(() => lookAt(room));
  const [wasHere, setWasHere] = useState(here);
  if (here !== wasHere) {
    setWasHere(here);
    // What came while nobody looked is new to whoever comes back.
    if (here) setLooking(lookAt(room));
  }

  const waiting = useMemo(() => waitingIn(outbox, room, me.id), [outbox, room, me.id]);
  const items = useMemo(
    () =>
      arrange(withWaiting(messages, waiting, me.id), {
        me: me.id,
        blocked: new Set(me.blocked),
        look: looking,
      }),
    [messages, waiting, me, looking],
  );
  const nameIn = (who: number) => (who === me.id ? "You" : nameOf(people.get(who)));

  const { last } = room;
  /** Sees to everything that depends on where the conversation stands. */
  const look = useCallback(() => {
    const { current: view } = scroller;
    if (!view) return;
    setDown(view.below < 300);
    if (view.above < AHEAD)
      loadOlder(id).then(
        (more) => setAll(!more),
        // It tries again with the next movement.
        () => undefined,
      );
    // A screen that nobody sits in front of has not been read.
    if (!here || !view.isInSight) return;
    const seq = view.isAtBottom ? last : Number(view.lowest()?.dataset.seq);
    if (seq) markRead(id, seq);
  }, [id, last, here]);

  useEffect(() => {
    if (!here) return;
    look();
    void clearNotices(id).catch(() => undefined);
  }, [id, here, look]);
  useEffect(() => () => closeRoom(id), [id]);

  // Whoever writes wants to see it.
  const newest = waiting.at(-1)?.id;
  useEffect(() => {
    if (newest) scroller.current?.toBottom();
  }, [newest]);

  const jump = useCallback(
    async (seq: number) => {
      const at = () => app.get().known?.messages.get(id);
      try {
        while (!messageAt(at(), seq) && (at()?.[0]?.seq ?? 0) > seq)
          if (!(await loadOlder(id))) break;
      } catch {
        return say("There is no connection at the moment.");
      }
      // They are on the screen after the next frame.
      await nextFrame();
      await nextFrame();
      const row = scroller.current?.rowOf(seq);
      if (!row) return say("This message is not there any more.");
      row.scrollIntoView({ block: "center" });
      row.animate([{ backgroundColor: "rgb(200 164 93 / 0.28)" }, {}], 1_600);
    },
    [id],
  );
  useEffect(() => {
    if (aim?.room !== id) return;
    wanted.set({ aim: undefined });
    void jump(aim.seq);
  }, [aim, id, jump]);

  const unread = unreadIn(room);
  const typist = [...(typing?.keys() ?? [])].find((who) => !me.blocked.includes(who));
  const newcomer = messages.at(-1);
  const isNews =
    newcomer !== undefined &&
    newcomer.at > looking.since &&
    newcomer.from !== me.id &&
    !newcomer.gone &&
    !newcomer.event &&
    !newcomer.covered &&
    !me.blocked.includes(newcomer.from);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div aria-hidden="true" className="absolute inset-0 opacity-80">
        <img src={hall.src} alt="" className="h-[78%] w-full object-cover object-top" />
        <div className="absolute inset-0 bg-[linear-gradient(rgb(11_10_8/0.35),rgb(11_10_8/0.82)_46%,var(--color-bg)_78%)]" />
      </div>
      <Scroller ref={scroller} onMove={look}>
        {isAll ? (
          <Beginning room={room} />
        ) : (
          <p className="py-3 text-center text-[0.8125rem] text-faint">
            {messages.length ? "" : "One moment…"}
          </p>
        )}
        {items.map((item) => (
          <Piece
            key={item.key}
            item={item}
            room={room}
            me={me.id}
            now={now}
            nameIn={nameIn}
            jump={jump}
          />
        ))}
        {typist !== undefined && (
          <div className="mt-2.25 grid animate-rise grid-cols-[2.125rem_1fr] items-end gap-2">
            <Face person={typist} className="h-9.75 w-8" />
            <span
              role="status"
              aria-label={`${nameIn(typist)} is typing`}
              className="bubble flex h-9.5 w-fit items-center gap-1 rounded-bl-[5px] px-3.25"
            >
              {[0, 1, 2].map((dot) => (
                <span
                  key={dot}
                  className="size-1.75 animate-dot rounded-full bg-accent"
                  style={{ animationDelay: `${dot * 160}ms` }}
                />
              ))}
            </span>
          </div>
        )}
      </Scroller>
      {/* For those who listen to the screen. */}
      <p role="status" className="sr-only">
        {isNews && `${nameIn(newcomer.from)}: ${lineOf(newcomer)}`}
      </p>
      {!isDown && (
        // It lies over what scrolls, in the same column, with the button that sends below it.
        <div className="gutter pointer-events-none absolute inset-0 overflow-hidden">
          <div className="column relative h-full">
            <button
              type="button"
              aria-label={
                unread ? `${count(unread, "new message")}, go to the newest` : "Go to the newest"
              }
              onClick={() => scroller.current?.glideToBottom()}
              className="pointer-events-auto absolute right-3.5 bottom-3.5 grid size-11 animate-rise place-items-center rounded-full bg-raised text-accent shadow-[inset_0_0_0_1px_rgb(200_164_93/0.3),0_6px_20px_#000a] wide:right-3.25"
            >
              <ArrowDown className="size-5.5" strokeWidth={1.75} aria-hidden="true" />
              {unread > 0 && <Count number={unread} className="absolute -top-1.5" />}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** How many messages wait. */
export function Count({
  number,
  quiet = false,
  className = "",
}: {
  number: number;
  quiet?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`h-5.25 min-w-5.25 flex-none rounded-full px-1.5 text-center text-[0.78125rem] leading-5.25 font-semibold tabular-nums ${quiet ? "bg-[#3a3427] text-fg" : "bg-action text-white"} ${className}`}
    >
      {number > 999 ? "999+" : number}
    </span>
  );
}

function Beginning({ room }: { room: Room }) {
  const kept = `Messages stay for ${KEEP_DAYS} days.`;
  const text =
    room.id === HALL
      ? `Everyone who holds one of The Gods is here. ${kept}`
      : room.kind === "group"
        ? kept
        : `Only the two of you are in this chat. ${kept}`;
  return (
    <p className="mx-auto max-w-72 pt-2 pb-4 text-center text-[0.8125rem] text-faint">{text}</p>
  );
}

function Piece({
  item,
  room,
  me,
  now,
  nameIn,
  jump,
}: {
  item: Item;
  room: Room;
  me: number;
  now: number;
  nameIn: (who: number) => string;
  jump: (seq: number) => void;
}) {
  switch (item.kind) {
    case "day":
      return (
        <h3 className="mx-auto mt-4 mb-2.5 w-fit rounded-full bg-raised/85 px-3 py-1 text-xs font-medium text-muted">
          {dayOf(item.at, now)}
        </h3>
      );
    case "new":
      return (
        <p className="my-3 flex items-center gap-3 text-xs font-medium text-accent before:h-px before:flex-1 before:bg-accent/35 after:h-px after:flex-1 after:bg-accent/35">
          New messages
        </p>
      );
    case "note":
      return <Note item={item} nameIn={nameIn} />;
    case "turn": {
      const mine = item.from === me;
      const bubbles = item.messages.map((message, i) => (
        <Bubble
          key={keyOf(message)}
          message={message}
          room={room.id}
          mine={mine}
          seen={message.seq <= room.seen}
          last={i === item.messages.length - 1}
          jump={jump}
        />
      ));
      if (mine) return <div className="mt-2.25 flex flex-col items-end gap-0.75">{bubbles}</div>;
      return (
        <div className="mt-2.25 grid grid-cols-[2.125rem_1fr] items-end gap-2">
          <button
            type="button"
            aria-label={nameIn(item.from)}
            onClick={() => go({ at: "person", person: item.from })}
          >
            <Face person={item.from} className="h-9.75 w-8" />
          </button>
          <div className="flex min-w-0 flex-col items-start gap-0.75">
            {room.kind !== "direct" && (
              <button
                type="button"
                onClick={() => go({ at: "person", person: item.from })}
                className="pl-3.25 text-[0.78125rem] font-semibold text-accent"
              >
                {nameIn(item.from)}
              </button>
            )}
            {bubbles}
          </div>
        </div>
      );
    }
  }
}

function Note({
  item: { message, count: number },
  nameIn,
}: {
  item: Extract<Item, { kind: "note" }>;
  nameIn: (who: number) => string;
}) {
  const { gone, seq } = message;
  const who = nameIn(message.from);
  const text =
    gone === "unsent"
      ? `${who} took back ${number === 1 ? "a message" : count(number, "message")}`
      : gone === "hidden"
        ? `${number === 1 ? "A message" : count(number, "message")} from ${who === "You" ? "you" : who} ${number === 1 ? "was" : "were"} hidden after reports`
        : eventOf(message, nameIn);
  return (
    <p
      data-seq={seq}
      className={`mx-auto my-2 max-w-80 text-center text-[0.8125rem] ${gone === "hidden" ? "text-error" : "text-faint"}`}
    >
      {text}
    </p>
  );
}
