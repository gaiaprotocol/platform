import { ApiError, call, send } from "@gaiaprotocol/wallet/api";
import { useEffect, useState } from "react";

/** One of The Gods, as our API describes it. */
export interface God {
  id: number;
  /** Stone, Fire or Water. */
  type: string;
  image: string;
  thumbnail: string;
}

const looked = new Map<number, Promise<God>>();

function lookUp(id: number): Promise<God> {
  let god = looked.get(id);
  if (!god) {
    god = call<God>(`/gods/${id}`);
    looked.set(id, god);
    // It may work the next time.
    god.catch(() => looked.delete(id));
  }
  return god;
}

/** Undefined until it is there, which takes a connection, and null when there is no such god. */
export function useGod(id: number, on: boolean): God | null | undefined {
  const [god, setGod] = useState<God | null>();
  useEffect(() => {
    let gone = false;
    lookUp(id).then(
      (found) => !gone && setGod(found),
      (error) => !gone && error instanceof ApiError && error.status === 404 && setGod(null),
    );
    return () => {
      gone = true;
    };
  }, [id, on]);
  return god;
}

/** All gods in the wallets of whoever is signed in. */
export const myGods = async () =>
  (await call<{ gods: God[] }>("/me/gods", { signedIn: true })).gods;

export const chooseFace = (god: number) => call("/me/face", send("PUT", { god }));

/** The picture behind a thumbnail. It is much larger. */
export const largeImage = (thumbnail: string) => thumbnail.replace(/\.jpg$/, ".png");
