import { HALL, NOTIFY, type Notify, type Person, type Room } from "@gaiaprotocol/valhalla";
import {
  Ban,
  Bell,
  BellOff,
  ChevronLeft,
  CircleUserRound,
  DoorOpen,
  Ellipsis,
  Search,
  UsersRound,
} from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { directWith, otherIn, unreadIn } from "../lib/known.ts";
import type { Outgoing } from "../lib/outgoing.ts";
import { go, goBack, openSearch } from "../lib/route.ts";
import { app, ask, openRoom, useKnown } from "../lib/valhalla.ts";
import { aboutOf, count, dayOf, nameOf, shortNameOf, timeOf, titleOf } from "../lib/words.ts";
import { Composer } from "./Composer.tsx";
import { RoomFace } from "./Face.tsx";
import { askToBlock } from "./MessageMenu.tsx";
import { Messages } from "./Messages.tsx";
import { closeSheet, confirm, openSheet, Row, SheetRows, SheetText } from "./Sheet.tsx";

/** A room, open to read and write. */
export function Chat({ id }: { id: number }) {
  const room = useKnown(({ rooms }) => rooms.get(id));
  if (!room) return <Missing>You are not in this chat any more.</Missing>;
  return <Conversation room={room} to={{ room: id }} />;
}

/** Someone to whom nobody here has written so far. The first message opens a room. */
export function FirstChat({ id }: { id: number }) {
  const person = useKnown(({ people }) => people.get(id));
  const me = useKnown((known) => known.me.id);
  const room = useKnown((known) => directWith(known, id));
  useEffect(() => {
    if (room) go({ at: "chat", room: room.id }, "replace");
  }, [room]);
  if (!person || person.erased || id === me) return <Missing>They are not in Valhalla.</Missing>;
  return <Conversation room={room ?? noRoom([me, id])} to={{ person: id }} />;
}

/** Stands in for the room of two people until there is one. */
const noRoom = (people: number[]): Room => ({
  id: 0,
  kind: "direct",
  title: null,
  people,
  owner: null,
  invited: false,
  waiting: false,
  first: 0,
  last: 0,
  read: 0,
  seen: 0,
  purged: 0,
  notify: "all",
});

export function Missing({ children }: { children: ReactNode }) {
  return (
    <div className="grid h-full place-content-center gap-4 p-8 text-center text-muted">
      <p>{children}</p>
      <button type="button" className="dark-button" onClick={() => goBack()}>
        Back to the chats
      </button>
    </div>
  );
}

function Conversation({ room, to }: { room: Room; to: Outgoing["to"] }) {
  const me = useKnown((known) => known.me);
  const other = useKnown(({ people }) => people.get(otherIn(room, me.id) ?? 0));
  return (
    <section className="flex h-full flex-col" aria-label={titleOf(room, other)}>
      <Head room={room} other={other} />
      <Messages room={room} />
      {room.invited ? (
        <Invitation room={room} other={other} />
      ) : (
        (whyNot(room, other, me) ?? (
          <>
            {room.waiting && (
              <Closed>{`${nameOf(other)} has not said yes to you so far. They get up to three messages.`}</Closed>
            )}
            <Composer to={to} room={room} key={room.id} />
          </>
        ))
      )}
    </section>
  );
}

/** Says why nobody can write here, if so. */
function whyNot(
  room: Room,
  other: Person | undefined,
  me: { covered: boolean; mutedUntil: number; blocked: number[] },
): ReactNode | undefined {
  if (me.mutedUntil > Date.now())
    return (
      <Closed>
        {`You cannot write until ${dayOf(me.mutedUntil)}, ${timeOf(me.mutedUntil)}, because several of your messages were hidden.`}
      </Closed>
    );
  if (room.kind !== "direct") return;
  if (me.covered) return <Closed>Private chats are closed for this account.</Closed>;
  if (!other?.inside) return <Closed>They are not in Valhalla any more.</Closed>;
  if (other.official) return <Closed>This account does not take private messages.</Closed>;
  if (me.blocked.includes(other.id))
    return (
      <Closed>
        You blocked them.{" "}
        <button
          type="button"
          className="font-semibold text-accent"
          onClick={() => void ask("block", { who: other.id, on: false })}
        >
          Unblock
        </button>
      </Closed>
    );
  return undefined;
}

const Closed = ({ children }: { children: ReactNode }) => (
  <p className="relative z-2 flex-none border-t border-line bg-bar px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-center text-sm text-muted not-last:pb-3">
    {children}
  </p>
);

/** Someone new wrote, or added this person to a group. */
function Invitation({ room, other }: { room: Room; other: Person | undefined }) {
  const isGroup = room.kind === "group";
  const from = useKnown((known) => known.people.get(room.owner ?? 0));
  const name = nameOf(isGroup ? from : other);
  const leave = async () => {
    if (await ask("leave", { room: room.id })) goBack();
  };
  return (
    <div className="relative z-2 flex-none border-t border-line bg-bar px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto max-w-lg">
        <p className="text-center text-[0.9375rem] text-muted">
          {isGroup
            ? `${name} leads this group. Do you want to be in it?`
            : `${name} wants to write to you. They do not see whether you read this.`}
        </p>
        <div className="mt-3.5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            className="gold-button"
            onClick={() => void openRoom(ask("accept", { room: room.id }))}
          >
            {isGroup ? "Join" : "Say yes"}
          </button>
          <button type="button" className="dark-button" onClick={() => void leave()}>
            {isGroup ? "Leave" : "Close"}
          </button>
        </div>
        {other && (
          <button
            type="button"
            className="mx-auto mt-3 block px-3 py-1.5 text-sm font-semibold text-error"
            onClick={() => askToBlock(other.id, name)}
          >
            Block
          </button>
        )}
      </div>
    </div>
  );
}

function Head({ room, other }: { room: Room; other: Person | undefined }) {
  const elsewhere = useKnown(({ rooms }) =>
    [...rooms.values()]
      .filter(({ id, notify }) => id !== room.id && notify !== "none")
      .reduce((sum, one) => sum + unreadIn(one), 0),
  );
  const about = () =>
    other ? go({ at: "person", person: other.id }) : room.id && go({ at: "about", room: room.id });
  return (
    <header className="relative z-3 flex flex-none items-center gap-2.75 border-b border-line bg-bg pt-[calc(env(safe-area-inset-top)+0.375rem)] pr-1.5 pb-2.5 pl-2">
      <button
        type="button"
        aria-label={elsewhere ? `Back, ${count(elsewhere, "message")} in other chats` : "Back"}
        className="flex h-11 items-center font-medium text-accent wide:hidden"
        onClick={() => goBack()}
      >
        <ChevronLeft className="-mr-0.75 size-7" strokeWidth={1.75} aria-hidden="true" />
        {elsewhere > 0 && <span className="pr-0.5">{elsewhere > 99 ? "99+" : elsewhere}</span>}
      </button>
      <button
        type="button"
        onClick={about}
        className="flex min-w-0 flex-1 items-center gap-2.75 text-left wide:pl-2"
      >
        <RoomFace
          room={room}
          className="h-[min(2.75rem,14vw)] w-[min(2.3125rem,11.8vw)]"
          showHere
        />
        <span className="min-w-0">
          <b className="block truncate text-[1.03125rem] font-semibold">{titleOf(room, other)}</b>
          <small className="block truncate text-[0.78125rem] text-muted">
            <State room={room} other={other} />
          </small>
        </span>
      </button>
      <button
        type="button"
        aria-label="More"
        className="tap text-accent"
        onClick={() => openSheet(<RoomMenu room={room} other={other} />)}
      >
        <Ellipsis className="size-6" strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>
  );
}

/** What goes on in a room at the moment. */
function State({ room, other }: { room: Room; other: Person | undefined }) {
  const on = app.use((now) => now.on);
  const here = useKnown((known) => known.here);
  const me = useKnown((known) => known.me);
  const typing = useTyping(room);
  if (!on) return "Connecting…";
  if (typing) return <span className="text-accent">{typing}</span>;
  if (room.kind === "direct")
    return other && here.has(other.id) ? "Here now" : other && aboutOf(other);
  if (room.id === HALL) return `${here.size.toLocaleString("en")} here now`;
  const others = room.people.filter((id) => here.has(id) && id !== me.id).length;
  return `${count(room.people.length, "person", "people")}${others ? `, ${others} here now` : ""}`;
}

/** Who is typing in a room, in words. */
export function useTyping(room: Room): string | undefined {
  const typing = useKnown((known) => known.typing.get(room.id));
  const people = useKnown((known) => known.people);
  const blocked = useKnown((known) => known.me.blocked);
  const who = [...(typing?.keys() ?? [])].filter((id) => !blocked.includes(id));
  const [first] = who;
  if (first === undefined) return;
  if (room.kind === "direct") return "typing…";
  return who.length > 1
    ? `${who.length} are typing…`
    : `${shortNameOf(people.get(first))} is typing…`;
}

const NOTIFY_WORDS: Record<Notify, string> = {
  all: "For every message",
  replies: "Only for answers to you",
  none: "Off",
};

/** When a phone rings for a room. */
export function chooseNotify(room: Room) {
  const choices = NOTIFY.filter((to) => room.kind !== "direct" || to !== "replies");
  openSheet(
    <>
      <SheetText title="Notifications" />
      <SheetRows>
        {choices.map((to) => (
          <Row
            key={to}
            icon={to === "none" ? BellOff : Bell}
            end={room.notify === to ? "Now" : undefined}
            onClick={() => {
              closeSheet();
              void ask("notify", { room: room.id, to });
            }}
          >
            {NOTIFY_WORDS[to]}
          </Row>
        ))}
      </SheetRows>
    </>,
  );
}

export const askToLeave = (room: Room) =>
  confirm({
    title: "Leave this group?",
    body: "You no longer get its messages. What you wrote stays, unless you take it back first.",
    yes: "Leave",
    onYes: () =>
      void ask("leave", { room: room.id }).then((left) => {
        if (left) go({ at: "chats" }, "replace");
      }),
  });

function RoomMenu({ room, other }: { room: Room; other: Person | undefined }) {
  const covered = useKnown((known) => known.me.covered);
  const then = (work: () => void) => () => {
    closeSheet();
    work();
  };
  return (
    <SheetRows>
      {other ? (
        <Row
          icon={CircleUserRound}
          onClick={then(() => go({ at: "person", person: other.id }))}
        >{`About ${nameOf(other)}`}</Row>
      ) : (
        <Row icon={UsersRound} onClick={then(() => go({ at: "about", room: room.id }))}>
          {room.id === HALL ? "About the Great Hall" : "People and settings"}
        </Row>
      )}
      {room.id > 0 && !covered && (
        <Row icon={Search} onClick={then(() => openSearch(room.id))}>
          Search in this chat
        </Row>
      )}
      {room.id > 0 && !covered && (
        <Row
          icon={room.notify === "none" ? BellOff : Bell}
          end={room.notify === "none" ? "Off" : room.notify === "all" ? "On" : "Answers"}
          onClick={() => chooseNotify(room)}
        >
          Notifications
        </Row>
      )}
      {room.kind === "group" && (
        <Row icon={DoorOpen} red onClick={() => askToLeave(room)}>
          Leave
        </Row>
      )}
      {other && (
        <Row icon={Ban} red onClick={() => askToBlock(other.id, nameOf(other))}>
          Block
        </Row>
      )}
    </SheetRows>
  );
}
