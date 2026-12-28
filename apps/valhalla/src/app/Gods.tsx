import { useMemo, useState } from "react";
import { go } from "../lib/route.ts";
import { useKnown } from "../lib/valhalla.ts";
import { count, nameOf, shortNameOf } from "../lib/words.ts";
import { Face } from "./Face.tsx";
import { fold, Hint, isCalled, SearchField } from "./Search.tsx";

/** Everyone in Valhalla, those who are here now first. */
export function Gods() {
  const people = useKnown((known) => known.people);
  const here = useKnown((known) => known.here);
  const me = useKnown((known) => known.me);
  const [words, setWords] = useState("");

  const all = useMemo(
    () =>
      [...people.values()]
        .filter((one) => one.inside && !one.erased && one.id !== me.id)
        .sort((a, b) => a.god - b.god),
    [people, me.id],
  );
  const wanted = fold(words.trim());
  const found = all.filter((one) => !wanted || isCalled(nameOf(one), one.god, wanted));
  const groups = [
    { title: "Here now", those: found.filter(({ id }) => here.has(id)) },
    { title: "Everyone else", those: found.filter(({ id }) => !here.has(id)) },
  ].filter(({ those }) => those.length);

  return (
    <>
      <header className="topbar px-4 wide:mb-3.5">
        <h1 className="flex items-baseline justify-between text-xl leading-(--tap) font-semibold">
          Gods
          <span className="text-sm font-normal text-muted">
            {count(all.length + 1, "person", "people")}
          </span>
        </h1>
      </header>
      <div className="flex-none px-4 pb-3">
        <SearchField value={words} onChange={setWords} placeholder="Name or number" />
      </div>
      <div className="scroll min-h-0 flex-1 px-4 pb-6">
        {groups.map(({ title, those }) => (
          <section key={title}>
            <h2 className="pt-4 pb-3 text-[0.8125rem] font-semibold text-muted">{title}</h2>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(4.75rem,40%),1fr))] gap-x-3 gap-y-5">
              {those.map((one) => (
                <li key={one.id}>
                  <button
                    type="button"
                    aria-label={nameOf(one)}
                    onClick={() => go({ at: "person", person: one.id })}
                    className="grid w-full justify-items-center gap-2 text-xs text-muted"
                  >
                    <Face person={one.id} showHere className="aspect-[5/6] w-17" />
                    <span className="max-w-full truncate">{shortNameOf(one)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {!found.length && (
          <Hint>{wanted ? "Nobody here goes by that." : "You are the first one here."}</Hint>
        )}
      </div>
    </>
  );
}
