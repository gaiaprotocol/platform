import type { Message } from "@gaiaprotocol/valhalla";
import { Search as SearchIcon, X } from "lucide-react";
import { type ReactNode, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { searchKept } from "../lib/kept.ts";
import { otherIn } from "../lib/known.ts";
import { go } from "../lib/route.ts";
import { Store } from "../lib/store.ts";
import { useKnown } from "../lib/valhalla.ts";
import { aboutOf, lineOf, nameOf, titleOf, whenOf } from "../lib/words.ts";
import { Face, RoomFace } from "./Face.tsx";
import { openAt } from "./Messages.tsx";

const MOST = 60;

/** Whether the list of chats shows a search, and in which room if only in one. */
export const searching = new Store<{ on: boolean; room?: number | undefined }>({ on: false });

export function searchIn(room: number) {
  go({ at: "chats" });
  searching.set({ on: true, room });
}
export const stopSearching = () => searching.set({ on: false, room: undefined });

export const fold = (text: string) => text.normalize("NFKC").toLocaleLowerCase();

export function SearchField({
  value,
  onChange,
  onClose,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  onClose?: () => void;
  placeholder: string;
}) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (onClose) field.current?.focus();
  }, [onClose]);
  return (
    <div className="field flex items-center">
      <SearchIcon className="ml-3.5 size-4.5 flex-none text-faint" aria-hidden="true" />
      <input
        ref={field}
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose?.();
        }}
        className="h-10 min-w-0 flex-1 bg-transparent px-2.5 outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
      />
      {(onClose ?? value) && (
        <button
          type="button"
          aria-label={onClose ? "Close the search" : "Clear"}
          onClick={() => (onClose ? onClose() : onChange(""))}
          className="grid size-10 flex-none place-items-center text-muted"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** Finds people, chats and words. The words are only looked for on this phone. */
export function Results({ words, room: only }: { words: string; room: number | undefined }) {
  const known = useKnown((all) => all);
  const wanted = useDeferredValue(fold(words.trim()));
  const [found, setFound] = useState<Message[]>([]);

  useEffect(() => {
    if (wanted.length < 2) return setFound([]);
    let gone = false;
    const hit = ({ text }: Message) => text !== undefined && fold(text).includes(wanted);
    const timer = setTimeout(
      () => void searchKept(hit, MOST, only).then((all) => !gone && setFound(all)),
      120,
    );
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [wanted, only]);

  const { people, rooms, me } = known;
  const persons = useMemo(
    () =>
      wanted && only === undefined
        ? [...people.values()]
            .filter(
              (one) => one.inside && one.id !== me.id && isCalled(nameOf(one), one.god, wanted),
            )
            .slice(0, 12)
        : [],
    [people, me.id, wanted, only],
  );
  const groups = useMemo(
    () =>
      wanted && only === undefined
        ? [...rooms.values()].filter(
            (room) => room.kind !== "direct" && fold(titleOf(room, undefined)).includes(wanted),
          )
        : [],
    [rooms, wanted, only],
  );

  if (!wanted)
    return (
      <Hint>
        {only === undefined
          ? "Find people, groups and what was said."
          : "Find something that was said in this chat."}
      </Hint>
    );
  if (!persons.length && !groups.length && !found.length)
    return <Hint>Nothing on this phone has these words.</Hint>;
  return (
    <div className="pb-4">
      {persons.length > 0 && <Heading>People</Heading>}
      {persons.map((one) => (
        <Result
          key={one.id}
          face={<Face person={one.id} className="h-12 w-10" showHere />}
          title={nameOf(one)}
          line={aboutOf(one)}
          onClick={() => go({ at: "person", person: one.id })}
        />
      ))}
      {groups.length > 0 && <Heading>Chats</Heading>}
      {groups.map((room) => (
        <Result
          key={room.id}
          face={<RoomFace room={room} className="h-12 w-10" />}
          title={titleOf(room, undefined)}
          onClick={() => go({ at: "chat", room: room.id })}
        />
      ))}
      {found.length > 0 && <Heading>Messages</Heading>}
      {found.map((message) => {
        const room = rooms.get(message.room);
        if (!room || me.blocked.includes(message.from)) return null;
        const from = message.from === me.id ? "You" : nameOf(people.get(message.from));
        const title = titleOf(room, people.get(otherIn(room, me.id) ?? 0));
        return (
          <Result
            key={`${message.room} ${message.seq}`}
            face={<Face person={message.from} className="h-12 w-10" />}
            title={room.kind === "direct" || only !== undefined ? from : `${from} in ${title}`}
            when={whenOf(message.at)}
            line={around(lineOf(message), wanted)}
            onClick={() => openAt(message.room, message.seq)}
          />
        );
      })}
    </div>
  );
}

/** Whether someone goes by a name or a number like this. */
export const isCalled = (name: string, god: number, wanted: string) =>
  fold(name).includes(wanted) || String(god) === wanted.replace(/^#/, "");

/** The part of a line in which the words are. */
export function around(line: string, wanted: string): string {
  const at = fold(line).indexOf(wanted);
  return at > 30 ? `…${line.slice(at - 20)}` : line;
}

export const Hint = ({ children }: { children: ReactNode }) => (
  <p className="px-8 py-12 text-center text-[0.9375rem] text-faint">{children}</p>
);

export const Heading = ({ children }: { children: ReactNode }) => (
  <h2 className="px-4 pt-5 pb-1.5 text-[0.8125rem] font-semibold text-muted">{children}</h2>
);

export function Result({
  face,
  title,
  line,
  when,
  end,
  onClick,
}: {
  face: ReactNode;
  title: string;
  line?: string;
  when?: string;
  end?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-16 w-full items-center gap-3.5 px-4 py-1.5 text-left active:bg-raised wide:hover:bg-surface"
    >
      {face}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <b className="truncate text-[0.96875rem] font-semibold">{title}</b>
          {when && <span className="ml-auto flex-none text-xs text-faint">{when}</span>}
        </span>
        {line && <span className="block truncate text-sm text-muted">{line}</span>}
      </span>
      {end}
    </button>
  );
}
