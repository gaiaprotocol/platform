import { useEffect, useState } from "react";
import { type God as GodInfo, myGods } from "../lib/gods.ts";
import { God } from "./Face.tsx";
import { SheetText } from "./Sheet.tsx";

/** All gods of the person, to choose one from. */
export function GodPicker({
  title,
  current,
  choose,
}: {
  title: string;
  current?: number;
  choose: (god: number) => void;
}) {
  const [gods, setGods] = useState<GodInfo[] | null>();
  useEffect(() => {
    let gone = false;
    myGods().then(
      (all) => !gone && setGods(all),
      () => !gone && setGods(null),
    );
    return () => {
      gone = true;
    };
  }, []);

  return (
    <>
      <SheetText title={title}>
        {gods === undefined && <p>One moment…</p>}
        {gods === null && <p>There is no connection at the moment.</p>}
        {gods?.length === 0 && <p>None of your wallets holds a god.</p>}
      </SheetText>
      <ul className="grid grid-cols-4 gap-x-3 gap-y-4 px-5 pb-4">
        {gods?.map(({ id, thumbnail }) => (
          <li key={id}>
            <button
              type="button"
              aria-pressed={current === id}
              onClick={() => choose(id)}
              className="grid w-full justify-items-center gap-2 text-xs text-muted aria-pressed:text-accent"
            >
              <God image={thumbnail} gold={current === id} className="aspect-[5/6] w-full" />
              {`#${id}`}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
