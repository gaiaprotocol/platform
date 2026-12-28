import type { Message, Room, Stats } from "@gaiaprotocol/valhalla";
import {
  Check,
  CheckCheck,
  CircleAlert,
  Clock3,
  DoorOpen,
  EyeOff,
  Pin,
  Search as SearchIcon,
  SquarePen,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import emblem from "../assets/emblem.webp";
import hall from "../assets/hall.webp";
import { otherIn, placeOf, unreadIn } from "../lib/known.ts";
import { waitingIn } from "../lib/outbox.ts";
import type { Outgoing } from "../lib/outgoing.ts";
import { closeSearch, go, openSearch, screen } from "../lib/route.ts";
import { app, shutOut, useKnown } from "../lib/valhalla.ts";
import { count, eventOf, lineOf, nameOf, shortNameOf, titleOf, whenOf } from "../lib/words.ts";
import { useTyping } from "./Chat.tsx";
import { God, RoomFace } from "./Face.tsx";
import { useMinutes } from "./hooks.ts";
import { Invites } from "./Invites.tsx";
import { Count } from "./Messages.tsx";
import { Results, SearchField } from "./Search.tsx";
import { confirm, openSheet, Row, SheetRows, SheetText } from "./Sheet.tsx";

const HEADER =
  "relative z-2 flex-none bg-bg px-3.5 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-2";

/** All chats of the person, the ones with something new first. */
export function Chats() {
  const search = screen.use((now) => now.search);
  return (
    <>
      {search && <Searching key={search.room} room={search.room} />}
      {/* It stays, so that it is where it was when the search is over. */}
      <div className={search ? "hidden" : "flex min-h-0 flex-1 flex-col"}>
        <header className={HEADER}>
          <Top />
        </header>
        <div className="scroll min-h-0 flex-1">
          <Now />
          <Invites />
          <List />
        </div>
      </div>
    </>
  );
}

function Searching({ room }: { room: number | undefined }) {
  const [words, setWords] = useState("");
  return (
    <>
      <header className={HEADER}>
        <div className="flex h-11 items-center">
          <SearchField
            value={words}
            onChange={setWords}
            onClose={closeSearch}
            placeholder={room === undefined ? "Search" : "Search in this chat"}
          />
        </div>
      </header>
      <div className="scroll min-h-0 flex-1">
        <Results words={words} room={room} />
      </div>
    </>
  );
}

function Top() {
  const on = app.use((now) => now.on);
  const covered = useKnown((known) => known.me.covered);
  return (
    <div className="grid grid-cols-[var(--tap)_minmax(0,1fr)_var(--tap)] items-center">
      <button
        type="button"
        aria-label="Search"
        className="tap text-accent"
        onClick={() => openSearch()}
      >
        <SearchIcon className="size-6" strokeWidth={1.75} aria-hidden="true" />
      </button>
      <h1 className="@container bg-bg">
        {/* Capitals take 0.7 of the font size. At 12px they stand in the middle without rounding. */}
        <span className="flex items-center justify-center gap-[0.5em] font-display text-[min(0.75rem/0.7,11cqi)] font-medium tracking-[0.13em]">
          <img src={emblem.src} alt="" className="emblem w-[2em]" />
          <Steady on={on} />
        </span>
      </h1>
      {!covered && (
        <button
          type="button"
          aria-label="New chat"
          className="tap text-accent"
          onClick={() => go({ at: "new" })}
        >
          <SquarePen className="size-6" strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** Coming back to the app always takes a moment, and that is not worth a word. */
function Steady({ on }: { on: boolean }) {
  const [isLate, setLate] = useState(false);
  useEffect(() => {
    if (on) return setLate(false);
    const timer = setTimeout(() => setLate(true), 1_500);
    return () => clearTimeout(timer);
  }, [on]);
  return isLate ? (
    <span role="status" className="font-sans text-[0.83em] tracking-normal text-muted">
      Connecting…
    </span>
  ) : (
    <span className="capitals">VALHALLA</span>
  );
}

/** Who is in the hall at the moment, standing in it. */
function Now() {
  const me = useKnown((known) => known.me);
  const here = useKnown((known) => known.here);
  const people = useKnown((known) => known.people);
  const others = [...here].filter((id) => id !== me.id && !me.blocked.includes(id)).slice(0, 60);
  return (
    <section
      aria-label="Here now"
      className="relative overflow-hidden border-b border-line after:absolute after:inset-x-0 after:top-19.5 after:h-px after:bg-accent/30"
    >
      <div
        aria-hidden="true"
        className="absolute left-1/2 aspect-video w-215 -translate-x-1/2 brightness-120"
        style={{
          top: "calc(4.875rem - 53.75rem * 0.5625 * 0.742)",
          background: `linear-gradient(transparent 73%, rgb(11 10 8 / 0.8) 77%), radial-gradient(ellipse 34% 9% at 50% 74%, rgb(200 164 93 / 0.26), transparent), url(${hall.src}) center / 100% 100%`,
        }}
      />
      <div className="scroll relative z-1 flex gap-3.75 overflow-x-auto overflow-y-hidden px-4.5 pt-3 pb-2.75 [scrollbar-width:none]">
        <Standing
          image={people.get(me.id)?.image}
          name="You"
          gold
          onClick={() => go({ at: "you" })}
        />
        {others.map((id) => (
          <Standing
            key={id}
            image={people.get(id)?.image}
            name={shortNameOf(people.get(id))}
            onClick={() => go({ at: "person", person: id })}
          />
        ))}
        {!others.length && (
          <p className="self-end pb-0.5 text-[0.6875rem] text-faint">Nobody else is here now.</p>
        )}
      </div>
    </section>
  );
}

function Standing({
  image,
  name,
  gold = false,
  onClick,
}: {
  image: string | undefined;
  name: string;
  gold?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-14 flex-none text-center text-[0.6875rem] ${gold ? "text-fg" : "text-muted"}`}
    >
      <God image={image} gold={gold} className="mx-auto mb-2 h-16.25 w-13.5" />
      <span className="block truncate">{name}</span>
    </button>
  );
}

function List() {
  const known = useKnown((all) => all);
  const outbox = app.use((now) => now.outbox);
  const { rooms, messages, me, stats } = known;
  const sorted = useMemo(() => {
    const at = (room: Room) =>
      Math.max(
        messages.get(room.id)?.at(-1)?.at ?? 0,
        ...waitingIn(outbox, room, me.id).map((one) => one.at),
      );
    return [...rooms.values()].sort(
      (a, b) => Number(b.kind === "hall") - Number(a.kind === "hall") || at(b) - at(a),
    );
  }, [rooms, messages, outbox, me.id]);

  return (
    <>
      {me.covered && stats && <Covered stats={stats} />}
      <ul aria-label="Chats">
        {sorted.map((room) => (
          <ChatRow key={room.id} room={room} />
        ))}
      </ul>
      {me.covered ? (
        <p className="px-8.5 py-5 text-center text-sm text-faint">
          Private chats are closed for this account, so nobody waits for an answer.
        </p>
      ) : (
        sorted.length === 1 && (
          <p className="px-8.5 py-10 text-center text-sm text-faint">
            Say hello in the Great Hall, or tap a god to write to them alone.
          </p>
        )
      )}
    </>
  );
}

/** What our own accounts see in place of what others write. */
function Covered({ stats }: { stats: Stats }) {
  const numbers = [
    ["Messages today", stats.messagesToday],
    ["People", stats.people],
    ["Hidden", stats.hiddenToday],
  ] as const;
  return (
    <section className="mx-3.5 my-3 grid grid-cols-[1.5rem_1fr] gap-x-3 gap-y-0.75 rounded-[14px] bg-surface px-3.75 pt-3.25 pb-3.5 text-sm text-muted shadow-[inset_0_0_0_1px_rgb(200_164_93/0.28)]">
      <EyeOff className="row-span-2 size-6 text-accent" strokeWidth={1.75} aria-hidden="true" />
      <h2 className="text-[0.96875rem] font-semibold text-fg">Covered for you</h2>
      <p>What others write is not sent to you.</p>
      <dl className="col-start-2 mt-2.25 flex gap-6.5">
        {numbers.map(([label, number]) => (
          <div key={label}>
            <dt className="text-xs">{label}</dt>
            <dd className="mt-px text-[1.1875rem] font-semibold text-fg tabular-nums">
              {number.toLocaleString("en")}
            </dd>
          </div>
        ))}
      </dl>
      {stats.shutOut.length > 0 && (
        <button
          type="button"
          className="col-start-2 mt-1 justify-self-start py-1.5 font-semibold text-accent"
          onClick={() => openSheet(<ShutOut />)}
        >
          {`${count(stats.shutOut.length, "account")} shut out`}
        </button>
      )}
    </section>
  );
}

function ShutOut() {
  const those = useKnown(({ stats }) => stats?.shutOut ?? none);
  return (
    <>
      <SheetText title="Shut out of Valhalla">
        <p>Tap one to let the account come in again.</p>
      </SheetText>
      <SheetRows>
        {those.map(({ id, god, at }) => (
          <Row key={id} icon={DoorOpen} end={whenOf(at)} onClick={() => askToLetIn(id, god)}>
            {`God #${god}`}
          </Row>
        ))}
      </SheetRows>
    </>
  );
}

const askToLetIn = (id: number, god: number) =>
  confirm({
    title: `Let the account of God #${god} in again?`,
    body: "It gets a new seat if it still holds a god. What it wrote before stays deleted.",
    yes: "Let it in",
    onYes: () => void shutOut(id, false),
  });

const none: readonly never[] = [];

function ChatRow({ room }: { room: Room }) {
  const { id, kind, invited, notify } = room;
  const me = useKnown((known) => known.me);
  const people = useKnown((known) => known.people);
  const messages = useKnown((known) => known.messages.get(id)) ?? none;
  const outbox = app.use((now) => now.outbox);
  const place = useKnown((known) => placeOf({ room: id }, known));
  const draft = app.use((now) => now.drafts[place]);
  const isOpen = screen.use(({ chat }) => chat?.at === "chat" && chat.room === id);
  const typing = useTyping(room);
  const now = useMinutes();

  const last = messages.findLast(({ from }) => !me.blocked.includes(from));
  const waiting = waitingIn(outbox, room, me.id).at(-1);
  const at = Math.max(last?.at ?? 0, waiting?.at ?? 0);
  const other = people.get(otherIn(room, me.id) ?? 0);
  const title = titleOf(room, other);
  const unread = unreadIn(room);
  const isPinned = kind === "hall";

  return (
    <li>
      <button
        type="button"
        aria-current={isOpen || undefined}
        onClick={() => go({ at: "chat", room: id })}
        className={`grid h-19.25 w-full grid-cols-[3.125rem_1fr] items-center gap-3.5 px-4 text-left active:bg-raised wide:hover:bg-surface aria-current:wide:bg-raised ${isPinned ? "bg-accent/5.5" : ""}`}
      >
        <RoomFace room={room} showHere />
        <span className="flex h-full min-w-0 flex-col justify-center gap-0.75 border-b border-hair">
          <span className="@container flex items-center gap-2">
            <b className="truncate text-[1.03125rem] font-semibold">{title}</b>
            {isPinned && (
              <Pin
                className="size-4 flex-none text-faint @max-[12rem]:hidden"
                strokeWidth={1.75}
                aria-label="Pinned"
              />
            )}
            {at > 0 && (
              <time className="ml-auto flex-none text-[0.78125rem] text-faint tabular-nums">
                {whenOf(at, now)}
              </time>
            )}
          </span>
          <span className="flex min-h-5.5 items-center gap-2 text-[0.90625rem] text-muted">
            {last?.covered && !waiting ? (
              <span role="img" aria-label="Covered for you" className="flex items-center gap-2">
                <EyeOff className="size-3.75 flex-none text-accent" strokeWidth={1.75} />
                <span className="bar my-1" style={{ width: 90 + ((last.seq * 37) % 100) }} />
              </span>
            ) : (
              <span className="min-w-0 flex-1 truncate">
                {typing ? (
                  <span className="text-accent">{typing}</span>
                ) : draft && !isOpen ? (
                  <>
                    <span className="text-error">Draft: </span>
                    {draft}
                  </>
                ) : (
                  <Line room={room} last={last} waiting={waiting} />
                )}
              </span>
            )}
            <span className="ml-auto flex flex-none items-center gap-1.5">
              {unread === 0 && !typing && <Way room={room} last={last} waiting={waiting} />}
              {unread > 0 &&
                (invited ? (
                  <span className="rounded-full bg-accent px-2 text-xs leading-5.25 font-semibold text-ink">
                    New
                  </span>
                ) : (
                  <Count number={unread} quiet={notify !== "all"} />
                ))}
            </span>
          </span>
        </span>
      </button>
    </li>
  );
}

/** The last thing that was said, in one line. */
function Line({
  room,
  last,
  waiting,
}: {
  room: Room;
  last: Message | undefined;
  waiting: Outgoing | undefined;
}): ReactNode {
  const me = useKnown((known) => known.me.id);
  const people = useKnown((known) => known.people);
  if (room.invited)
    return room.kind === "group" ? "You were added to this group" : "Wants to write to you";
  if (waiting) {
    const { photo: _, ...words } = waiting;
    return `You: ${lineOf(waiting.photo && !waiting.text ? { ...words, text: "Photo" } : words)}`;
  }
  if (!last) return "No messages so far";
  const nameIn = (who: number) => (who === me ? "You" : nameOf(people.get(who)));
  if (last.event) return eventOf(last, nameIn);
  if (last.from === me) return `You: ${lineOf(last)}`;
  if (room.kind === "direct") return lineOf(last);
  return (
    <>
      <span className="text-fg/85">{`${shortNameOf(people.get(last.from))}: `}</span>
      {lineOf(last)}
    </>
  );
}

/** How far the last message has come, when it is one's own. */
function Way({
  room,
  last,
  waiting,
}: {
  room: Room;
  last: Message | undefined;
  waiting: Outgoing | undefined;
}) {
  const me = useKnown((known) => known.me.id);
  const look = { className: "size-4.25", strokeWidth: 1.75 };
  if (waiting?.error)
    return <CircleAlert {...look} className="size-4.25 text-error" aria-label="Not sent" />;
  if (waiting) return <Clock3 {...look} aria-label="On its way" />;
  if (last?.from !== me || last.event || last.gone) return null;
  if (last.seq <= room.seen)
    return <CheckCheck {...look} className="size-4.25 text-accent" aria-label="Read" />;
  return <Check {...look} aria-label="Sent" />;
}
