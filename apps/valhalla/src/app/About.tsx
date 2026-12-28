import { HALL, KEEP_DAYS, LIMITS, type Person, type Room } from "@gaiaprotocol/valhalla";
import {
  Bell,
  BellOff,
  ChevronLeft,
  Crown,
  DoorOpen,
  Pencil,
  ScrollText,
  Search,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { useState } from "react";
import { go, goBack, openSearch } from "../lib/route.ts";
import { ask, useKnown } from "../lib/valhalla.ts";
import { aboutOf, count, nameOf, titleOf } from "../lib/words.ts";
import { askToLeave, chooseNotify, Missing } from "./Chat.tsx";
import { Face, RoomFace } from "./Face.tsx";
import { ChoosePeople } from "./NewChat.tsx";
import { Result } from "./Search.tsx";
import { closeSheet, confirm, openSheet, Row, SheetButtons, SheetText } from "./Sheet.tsx";

/** Who is in a room, and how it is set up. */
export function About({ id }: { id: number }) {
  const room = useKnown(({ rooms }) => rooms.get(id));
  if (!room || room.kind === "direct") return <Missing>There is nothing to see here.</Missing>;
  return <AboutRoom room={room} />;
}

function AboutRoom({ room }: { room: Room }) {
  const me = useKnown((known) => known.me);
  const here = useKnown((known) => known.here);
  const people = useKnown((known) => known.people);
  const isHall = room.id === HALL;
  const leads = room.owner === me.id;
  const everyone = [...people.values()].filter(({ inside, erased }) => inside && !erased).length;
  const title = titleOf(room, undefined);
  return (
    <section aria-label={title} className="scroll gutter h-full">
      <header className="column px-2 pt-[calc(env(safe-area-inset-top)+0.5rem)]">
        <button
          type="button"
          aria-label="Back"
          onClick={() => goBack()}
          className="tap text-accent"
        >
          <ChevronLeft className="size-7" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </header>
      <div className="mx-auto max-w-lg px-4.5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="grid justify-items-center pb-6 text-center">
          <RoomFace room={room} className="h-30 w-25" />
          <h1 className="mt-4 text-2xl font-semibold text-balance">{title}</h1>
          <p className="mt-1 text-[0.9375rem] text-muted">
            {isHall
              ? `${count(everyone, "person", "people")}, ${here.size.toLocaleString("en")} here now`
              : count(room.people.length, "person", "people")}
          </p>
          <p className="mt-3 max-w-80 text-sm text-faint">
            {isHall && "Everyone who holds one of The Gods is in this room. "}
            {`Messages stay for ${KEEP_DAYS} days, then they are deleted.`}
          </p>
        </div>
        <div className="rows">
          {!me.covered && (
            <Row
              icon={room.notify === "none" ? BellOff : Bell}
              end={room.notify === "none" ? "Off" : room.notify === "all" ? "On" : "Answers"}
              onClick={() => chooseNotify(room)}
            >
              Notifications
            </Row>
          )}
          {!me.covered && (
            <Row icon={Search} onClick={() => openSearch(room.id)}>
              Search in this chat
            </Row>
          )}
          {isHall && (
            <a href="/rules" target="_blank">
              <ScrollText className="size-5" strokeWidth={1.75} aria-hidden="true" />
              House rules
            </a>
          )}
          {leads && (
            <Row icon={Pencil} onClick={() => openSheet(<Rename room={room} />)}>
              Change the name
            </Row>
          )}
          {!isHall && !room.invited && room.people.length < LIMITS.group && (
            <Row icon={UserPlus} onClick={() => openSheet(<Add room={room} />)}>
              Add people
            </Row>
          )}
          {!isHall && (
            <Row icon={DoorOpen} red onClick={() => askToLeave(room)}>
              Leave
            </Row>
          )}
        </div>
        {!isHall && (
          <ul className="-mx-4.5 pt-4">
            {room.people.map((id) => (
              <li key={id}>
                <Member room={room} person={people.get(id)} id={id} leads={leads} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function Member({
  room,
  person,
  id,
  leads,
}: {
  room: Room;
  person: Person | undefined;
  id: number;
  leads: boolean;
}) {
  const isMe = useKnown((known) => known.me.id === id);
  const name = nameOf(person);
  return (
    <div className="flex items-center">
      <div className="min-w-0 flex-1">
        <Result
          face={<Face person={id} showHere className="h-12 w-10" />}
          title={isMe ? "You" : name}
          line={person ? aboutOf(person) : ""}
          end={
            room.owner === id && (
              <Crown
                className="size-4.5 text-accent"
                strokeWidth={1.75}
                aria-label="Leads the group"
              />
            )
          }
          onClick={() => go({ at: "person", person: id })}
        />
      </div>
      {leads && !isMe && (
        <button
          type="button"
          aria-label={`Take ${name} out of the group`}
          className="tap mr-2 text-faint"
          onClick={() =>
            confirm({
              title: `Take ${name} out?`,
              body: "They no longer get the messages of this group. The others see that you did it.",
              yes: "Take out",
              onYes: () => void ask("remove", { room: room.id, who: id }),
            })
          }
        >
          <UserMinus className="size-5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function Rename({ room }: { room: Room }) {
  const [title, setTitle] = useState(room.title ?? "");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        closeSheet();
        void ask("rename", { room: room.id, title });
      }}
    >
      <SheetText title="Change the name of the group" />
      <SheetButtons>
        <TitleField value={title} onChange={setTitle} />
        <button type="submit" disabled={!title.trim()} className="gold-button">
          Save
        </button>
      </SheetButtons>
    </form>
  );
}

export function TitleField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      type="text"
      value={value}
      maxLength={LIMITS.title}
      placeholder="Name of the group"
      aria-label="Name of the group"
      autoComplete="off"
      onChange={(event) => onChange(event.target.value)}
      className="field h-12 px-4.5"
    />
  );
}

function Add({ room }: { room: Room }) {
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  return (
    <div className="flex h-[80dvh] flex-col">
      <SheetText title="Add people" />
      <ChoosePeople
        chosen={chosen}
        onChange={setChosen}
        leaveOut={room.people}
        most={LIMITS.group - room.people.length}
      />
      <SheetButtons>
        <button
          type="button"
          disabled={!chosen.size}
          className="gold-button"
          onClick={() => {
            closeSheet();
            void ask("add", { room: room.id, people: [...chosen] });
          }}
        >
          {chosen.size ? `Add ${count(chosen.size, "person", "people")}` : "Add"}
        </button>
      </SheetButtons>
    </div>
  );
}
