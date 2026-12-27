import type { GodCard } from "./protocol.ts";

/** Who is calling. gaia-api checked all of it, and nobody else can say it. */
export interface Caller {
  /** The id of the account. Other people never get it. */
  account: string;
  /** Tells this sign-in from others of the same account. */
  session: string;
  /** What others write must not be sent to this device. */
  covered: boolean;
}

/** Someone at the door, who holds a god. */
export interface Visitor extends Caller {
  god: number;
  element: string;
  image: string;
  /** The .gaia name of the wallet that holds the god, without the ending. */
  name: string | null;
  /** Some gods in that wallet, and how many it holds. */
  gods: GodCard[];
  held: number;
  /** An account of Gaia itself. */
  official: boolean;
}

const HEADER = "x-caller";

/** Names can have any letter, but headers cannot. */
export const withCaller = (headers: Headers, caller: Caller | Visitor): Headers => {
  headers.set(HEADER, encodeURIComponent(JSON.stringify(caller)));
  return headers;
};

/** Whoever comes to the socket is a visitor. For anything else a caller is enough. */
export const callerOf = <T extends Caller = Caller>(request: { headers: Headers }): T => {
  const header = request.headers.get(HEADER);
  if (!header) throw new Error("Nobody said who this is");
  return JSON.parse(decodeURIComponent(header)) as T;
};

/** What gaia-api can ask of Valhalla, besides passing requests on. */
export interface Doorkeeper {
  /**
   * Takes the seats of everyone whose account is not on the list of accounts that hold a god.
   * Someone who came in shortly before the list was made keeps theirs until the next one.
   */
  keepOnly(accounts: string[], madeAt: number): Promise<void>;
  /** Hangs up on one sign-in, or on all of the account, and sends it no more push messages. */
  signOut(account: string, session?: string): Promise<void>;
  /** Takes back everything that an account wrote. It does not have to hold a god any more. */
  erase(account: string): Promise<void>;
}
