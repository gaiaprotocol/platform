import type { Draft } from "@gaiaprotocol/valhalla";

/** A message that has not reached the hall so far. */
export interface Outgoing extends Pick<Draft, "id" | "text" | "god" | "reply"> {
  /** The room it goes to, or the person when there is no room with them yet. */
  to: { room: number } | { person: number };
  at: number;
  photo?: {
    width: number;
    height: number;
    jpeg: ArrayBuffer;
    /** What the hall calls it, once it is there. */
    id?: string;
  };
  /** Why the hall did not take it. It stays until its sender tries again or drops it. */
  error?: string;
}
