import type { Person, Room } from "@gaiaprotocol/valhalla";
import {
  Ban,
  Bell,
  BellOff,
  ChevronLeft,
  DoorClosed,
  Flag,
  MessageCircle,
  Search,
  UsersRound,
} from "lucide-react";
import { useMemo, useState } from "react";
import { largeImage } from "../lib/gods.ts";
import { directWith, otherIn } from "../lib/known.ts";
import { go, goBack, openSearch } from "../lib/route.ts";
import { ask, shutOut, useKnown } from "../lib/valhalla.ts";
import { aboutOf, count, lineOf, nameOf, titleOf, whenOf } from "../lib/words.ts";
import { chooseNotify, Missing } from "./Chat.tsx";
import { Face, God, RoomFace } from "./Face.tsx";
import { askToBlock, askToReport } from "./MessageMenu.tsx";
import { Result } from "./Search.tsx";
import { closeSheet, confirm, openSheet, Row, SheetText } from "./Sheet.tsx";

/** Someone's god, and what can be done with them. */
export function Profile({ id }: { id: number }) {
  const person = useKnown(({ people }) => people.get(id));
  const isMe = useKnown((known) => known.me.id === id);
  if (!person || person.erased) return <Missing>They are not in Valhalla any more.</Missing>;
  return (
    <section aria-label={nameOf(person)} className="scroll h-full">
      <Picture person={person} />
      {!isMe && <Doing person={person} />}
      <Shelf person={person} />
      {!isMe && <More person={person} />}
    </section>
  );
}

function Picture({ person }: { person: Person }) {
  const here = useKnown((known) => known.here.has(person.id));
  const { image, inside, official } = person;
  const [isLoaded, setLoaded] = useState(false);
  const where = !inside ? ", not in Valhalla any more" : here ? ", here now" : "";
  return (
    <header className="relative h-[27.875rem] wide:h-[34rem]">
      <div className="absolute inset-y-0 left-1/2 w-full max-w-136 -translate-x-1/2 min-[34rem]:mask-[linear-gradient(90deg,transparent,#000_22%,#000_78%,transparent)]">
        {/* The large picture takes a moment. Until then the small one stands in for it. */}
        {[image, largeImage(image)].map((address, i) => (
          <img
            key={address}
            src={address}
            alt=""
            draggable={false}
            onLoad={() => i === 1 && setLoaded(true)}
            className={`absolute inset-0 size-full object-cover object-[50%_6%] transition-opacity duration-300 ${i === 1 && !isLoaded ? "opacity-0" : ""}`}
          />
        ))}
      </div>
      <span
        aria-hidden="true"
        className="absolute inset-0 bg-[linear-gradient(rgb(11_10_8/0.5),transparent_24%,transparent_54%,var(--color-bg)_99%)]"
      />
      <button
        type="button"
        aria-label="Back"
        onClick={() => goBack()}
        className="tap absolute top-[calc(env(safe-area-inset-top)+0.125rem)] left-2"
      >
        <ChevronLeft className="size-7" strokeWidth={1.75} aria-hidden="true" />
      </button>
      <div className="absolute inset-x-5 bottom-0 text-center">
        <h1 className="text-[1.6875rem] leading-tight font-semibold tracking-[-0.01em]">
          {nameOf(person)}
        </h1>
        <p className="mt-1.25 text-[0.9375rem] text-muted">
          {`${aboutOf(person)}${where}`}
          {official && <span className="block text-accent">An account of Gaia itself</span>}
        </p>
      </div>
    </header>
  );
}

function Doing({ person }: { person: Person }) {
  const room = useKnown((known) => directWith(known, person.id));
  const covered = useKnown((known) => known.me.covered);
  const canWrite = person.inside && !person.official && !covered;
  const write = () => go(room ? { at: "chat", room: room.id } : { at: "to", person: person.id });
  return (
    <div className="mx-auto flex max-w-lg flex-wrap gap-2.25 px-4.5 pt-4.5 pb-1">
      <button
        type="button"
        disabled={!canWrite}
        onClick={write}
        className="gold-button flex-[2.1_1_auto] px-3"
      >
        <MessageCircle className="size-5" strokeWidth={1.75} aria-hidden="true" />
        Message
      </button>
      {room && (
        <>
          <button
            type="button"
            aria-label="Notifications"
            onClick={() => chooseNotify(room)}
            className="dark-button flex-[1_1_var(--tap)] px-0"
          >
            {room.notify === "none" ? (
              <BellOff className="size-5" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Bell className="size-5" strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            aria-label="Search in this chat"
            onClick={() => openSearch(room.id)}
            className="dark-button flex-[1_1_var(--tap)] px-0"
          >
            <Search className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </>
      )}
      {!canWrite && person.inside && (
        <p className="basis-full text-center text-sm text-faint">
          {covered
            ? "Private chats are closed for this account."
            : "This account does not take private messages."}
        </p>
      )}
    </div>
  );
}

function Shelf({ person }: { person: Person }) {
  const { gods, held } = person;
  return (
    <section className="mx-auto max-w-lg px-5 pt-4.25">
      <h2 className="text-[0.8125rem] font-semibold text-muted">{`Gods of ${nameOf(person)}`}</h2>
      <ul className="scroll -mx-5 flex gap-3.25 overflow-x-auto px-5 pt-2.75 pb-1 [scrollbar-width:none]">
        {gods.map(({ id, image }) => (
          <li key={id} className="flex-none">
            <a
              href={`https://gods.gaia.cc/god/${id}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`God #${id}`}
            >
              <God image={image} className="h-18 w-15" />
            </a>
          </li>
        ))}
        {held > gods.length && (
          <li className="grid flex-none place-items-center px-2 text-sm text-muted">
            {`and ${(held - gods.length).toLocaleString("en")} more`}
          </li>
        )}
      </ul>
    </section>
  );
}

function More({ person }: { person: Person }) {
  const { id } = person;
  const name = nameOf(person);
  const rooms = useKnown((known) => known.rooms);
  const blocked = useKnown((known) => known.me.blocked.includes(id));
  const covered = useKnown((known) => known.me.covered);
  const isGaia = useKnown((known) => Boolean(known.people.get(known.me.id)?.official));
  const shared = [...rooms.values()].filter(
    (room) => room.kind === "group" && room.people.includes(id),
  );
  return (
    <div className="mx-auto max-w-lg px-4.5 pt-4.5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <div className="rows">
        {shared.length > 0 && (
          <Row icon={UsersRound} end={shared.length} onClick={() => showShared(shared, name)}>
            Groups you share
          </Row>
        )}
        {!covered && (
          <Row
            icon={Ban}
            red={!blocked}
            onClick={() =>
              blocked ? void ask("block", { who: id, on: false }) : askToBlock(id, name)
            }
          >
            {blocked ? "Unblock" : "Block"}
          </Row>
        )}
        {!covered && (
          <Row icon={Flag} red onClick={() => openSheet(<ReportWhich person={person} />)}>
            Report
          </Row>
        )}
        {isGaia && !person.official && (
          <Row icon={DoorClosed} red onClick={() => askToShutOut(id, name)}>
            Shut out of Valhalla
          </Row>
        )}
      </div>
    </div>
  );
}

const askToShutOut = (id: number, name: string) =>
  confirm({
    title: `Shut ${name} out?`,
    body: "Everything they wrote is deleted for everyone, and their account cannot come in again. You can let it in later, but what they wrote stays deleted.",
    yes: "Shut them out",
    onYes: () => void shutOut(id, true),
  });

const showShared = (shared: Room[], name: string) =>
  openSheet(
    <>
      <SheetText title={`Groups with ${name}`} />
      {shared.map((room) => (
        <Result
          key={room.id}
          face={<RoomFace room={room} className="h-12 w-10" />}
          title={titleOf(room, undefined)}
          line={count(room.people.length, "person", "people")}
          onClick={() => {
            closeSheet();
            go({ at: "chat", room: room.id });
          }}
        />
      ))}
    </>,
  );

/** Reports are about a message, so the person picks the one. */
function ReportWhich({ person }: { person: Person }) {
  const known = useKnown((all) => all);
  const theirs = useMemo(
    () =>
      [...known.messages.values()]
        .flat()
        .filter(
          ({ from, gone, event, covered }) => from === person.id && !gone && !event && !covered,
        )
        .sort((a, b) => b.at - a.at)
        .slice(0, 20),
    [known.messages, person.id],
  );
  const name = nameOf(person);
  return (
    <>
      <SheetText title={`Report ${name}`}>
        <p>
          {theirs.length
            ? "Which message breaks the house rules?"
            : "Nothing that they wrote lately is on this phone. Hold a message in a chat to report it."}
        </p>
      </SheetText>
      {theirs.map((message) => {
        const room = known.rooms.get(message.room);
        const other = known.people.get(room ? (otherIn(room, known.me.id) ?? 0) : 0);
        return (
          <Result
            key={`${message.room} ${message.seq}`}
            face={<Face person={person.id} className="h-12 w-10" />}
            title={room ? titleOf(room, other) : name}
            when={whenOf(message.at)}
            line={lineOf(message)}
            onClick={() => askToReport(message, name)}
          />
        );
      })}
    </>
  );
}
