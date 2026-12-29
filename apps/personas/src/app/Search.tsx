import { nameOfTag } from "@gaiaprotocol/personas/words";
import { useQuery } from "@tanstack/react-query";
import { Hash, Search as Glass } from "lucide-react";
import { useDeferredValue, useEffect, useId, useState } from "react";
import { useCovered } from "../lib/personas.ts";
import { findQuery } from "../lib/queries.ts";
import { go } from "../lib/route.ts";
import { aboutOf } from "../lib/words.ts";
import { Face, Name, pageOf } from "./Gods.tsx";
import { Link } from "./Link.tsx";

/** Waits until someone stops typing, because every look costs a request. */
function useSettled(typed: string): string {
  const [settled, setSettled] = useState(typed);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(typed), 280);
    return () => clearTimeout(timer);
  }, [typed]);
  return useDeferredValue(settled);
}

const TAG = /^[#＃]?([\p{L}\p{M}\p{N}_]+)$/u;

/** Finds people by their name or the number of their god, and posts by their #tag. */
export function Search({ isOver = false }: { isOver?: boolean }) {
  const [typed, setTyped] = useState("");
  const [isOpen, setOpen] = useState(false);
  const covered = useCovered();
  const list = useId();
  const wanted = useSettled(typed.trim());
  const { data: people = [], isFetching } = useQuery(findQuery(wanted.replace(/^[@#＃]/, "")));
  const tag = covered ? undefined : TAG.exec(typed.trim())?.[1];
  const shows = typed.trim() !== "" && (isOpen || !isOver);
  const done = () => {
    setTyped("");
    setOpen(false);
  };
  return (
    <div
      role="search"
      className="relative"
      onFocus={() => setOpen(true)}
      onBlur={({ currentTarget, relatedTarget }) =>
        currentTarget.contains(relatedTarget) || setOpen(false)
      }
    >
      <Glass
        className="pointer-events-none absolute top-1/2 left-4.5 size-4.75 -translate-y-1/2 text-muted"
        strokeWidth={1.9}
        aria-hidden="true"
      />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const [first] = people;
          const to = first && pageOf(first);
          if (typed.startsWith("#") && tag) go({ at: "tag", tag: nameOfTag(tag) });
          else if (to) go(to);
          else if (tag) go({ at: "tag", tag: nameOfTag(tag) });
          else return;
          done();
        }}
      >
        <input
          type="search"
          value={typed}
          placeholder={covered ? "Search by the number of a god" : "Search gods and #tags"}
          aria-label="Search"
          aria-controls={list}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          className="field h-10.75 pr-4 pl-12.5 [&::-webkit-search-cancel-button]:appearance-none"
          onChange={(event) => setTyped(event.target.value)}
        />
      </form>
      {shows && (
        <div
          id={list}
          className={
            isOver
              ? "float absolute inset-x-0 top-full z-20 mt-2 animate-rise overflow-hidden py-2"
              : "mt-2 -mb-2 animate-rise"
          }
        >
          {people.map((person) => {
            const to = pageOf(person);
            return to && person.god ? (
              <Link key={person.god.id} to={to} className="row" onClick={done}>
                <Face god={person.god} size={42} />
                <span className="min-w-0 flex-1 leading-snug">
                  <span className="flex items-center gap-1.25">
                    <Name person={person} />
                  </span>
                  <small className="block text-sm text-muted">{aboutOf(person)}</small>
                </span>
              </Link>
            ) : null;
          })}
          {tag && (
            <Link to={{ at: "tag", tag: nameOfTag(tag) }} className="row" onClick={done}>
              <span className="grid size-10.5 flex-none place-items-center rounded-full bg-raised text-accent">
                <Hash className="size-5" aria-hidden="true" />
              </span>
              <b className="truncate">#{tag}</b>
            </Link>
          )}
          {!people.length && !tag && (
            <p className="px-4 py-3 text-muted">
              {isFetching ? "Looking…" : "Nobody here is called that."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
