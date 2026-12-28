import { LIMITS } from "@gaiaprotocol/valhalla";
import { Check, ChevronLeft } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { directWith } from "../lib/known.ts";
import { go, goBack, screen } from "../lib/route.ts";
import { ask, openRoom, useKnown } from "../lib/valhalla.ts";
import { aboutOf, count, nameOf } from "../lib/words.ts";
import { TitleField } from "./About.tsx";
import { Face } from "./Face.tsx";
import { fold, Hint, isCalled, Result, SearchField } from "./Search.tsx";

/** Choosing whom to write to. More than one makes a group. */
export function NewChat() {
  const known = useKnown((all) => all);
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [title, setTitle] = useState("");
  const [isBusy, setBusy] = useState(false);
  /** The group that was asked for. When its answer got lost, asking again does not make another. */
  const asked = useRef<{ id: string; what: string }>(undefined);
  const [first] = chosen;
  const isGroup = chosen.size > 1;

  const begin = async () => {
    if (first === undefined) return;
    if (!isGroup) {
      const room = directWith(known, first);
      return go(room ? { at: "chat", room: room.id } : { at: "to", person: first }, "replace");
    }
    const what = JSON.stringify([title.trim(), ...chosen]);
    if (asked.current?.what !== what) asked.current = { id: crypto.randomUUID(), what };
    const { id } = asked.current;
    setBusy(true);
    const room = await openRoom(ask("group", { id, title, people: [...chosen] }));
    setBusy(false);
    // Whoever has gone somewhere else meanwhile stays there.
    if (room !== undefined && screen.get().here.at === "new") go({ at: "chat", room }, "replace");
  };

  return (
    <form
      data-busy={chosen.size ? "" : undefined}
      className="flex h-full flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void begin();
      }}
    >
      <header className="topbar gutter wide:mb-3.5 wide:overflow-hidden">
        <div className="column flex items-center gap-1.5 px-2">
          <button
            type="button"
            aria-label="Back"
            onClick={() => goBack()}
            className="tap text-accent"
          >
            <ChevronLeft className="size-7" strokeWidth={1.75} aria-hidden="true" />
          </button>
          <h1 className="text-lg font-semibold">New chat</h1>
          <span className="ml-auto pr-2 text-sm text-muted">
            {chosen.size > 0 && `${chosen.size} chosen`}
          </span>
        </div>
      </header>
      <ChoosePeople chosen={chosen} onChange={setChosen} leaveOut={[]} most={LIMITS.group - 1} />
      <div className="mx-auto grid w-full max-w-lg flex-none gap-2.5 px-4.5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {isGroup && <TitleField value={title} onChange={setTitle} />}
        <button
          type="submit"
          disabled={!chosen.size || isBusy || (isGroup && !title.trim())}
          className="gold-button"
        >
          {isGroup ? `Make a group of ${chosen.size + 1}` : "Write"}
        </button>
      </div>
    </form>
  );
}

/** A list of everyone with a mark at those who are chosen. */
export function ChoosePeople({
  chosen,
  onChange,
  leaveOut,
  most,
}: {
  chosen: ReadonlySet<number>;
  onChange: (chosen: ReadonlySet<number>) => void;
  leaveOut: readonly number[];
  most: number;
}) {
  const people = useKnown((known) => known.people);
  const here = useKnown((known) => known.here);
  const me = useKnown((known) => known.me);
  const [words, setWords] = useState("");
  const wanted = fold(words.trim());

  const all = useMemo(() => {
    const out = new Set([...leaveOut, ...me.blocked, me.id]);
    return [...people.values()]
      .filter((one) => one.inside && !one.erased && !one.official && !out.has(one.id))
      .sort((a, b) => Number(here.has(b.id)) - Number(here.has(a.id)) || a.god - b.god);
  }, [people, here, me, leaveOut]);
  const found = all.filter((one) => !wanted || isCalled(nameOf(one), one.god, wanted));

  const toggle = (id: number) => {
    const next = new Set(chosen);
    if (!next.delete(id) && next.size < most) next.add(id);
    onChange(next);
  };
  return (
    <>
      <div className="gutter flex-none overflow-hidden">
        <div className="column px-4 pb-2">
          <SearchField value={words} onChange={setWords} placeholder="Name or number" />
        </div>
      </div>
      <ul className="scroll gutter min-h-0 flex-1">
        {found.map((one) => (
          <li key={one.id} className="column">
            <Result
              face={<Face person={one.id} showHere className="h-12 w-10" />}
              title={nameOf(one)}
              line={aboutOf(one)}
              end={
                <span
                  className={`grid size-6 flex-none place-items-center rounded-full ${chosen.has(one.id) ? "bg-accent text-ink" : "shadow-[inset_0_0_0_1.5px_var(--color-faint)]"}`}
                >
                  {chosen.has(one.id) && (
                    <Check className="size-4" strokeWidth={3} aria-label="Chosen" />
                  )}
                </span>
              }
              onClick={() => toggle(one.id)}
            />
          </li>
        ))}
        {!found.length && (
          <Hint>
            {wanted ? "Nobody here goes by that." : `There is nobody else to choose at the moment.`}
          </Hint>
        )}
        {chosen.size >= most && (
          <Hint>{`A group has at most ${count(LIMITS.group, "person", "people")}.`}</Hint>
        )}
      </ul>
    </>
  );
}
