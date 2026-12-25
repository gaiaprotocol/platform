export type Address = `0x${string}`;

/** What gaia-api tells anyone about a name. */
export interface NameRecord {
  name: string;
  /** Whether someone in God Mode can register the name now. */
  available: boolean;
  /**
   * Why they cannot. "claiming": someone may be putting it on ENS right now. "on-ens": someone
   * with a god has it there. That is mostly its last holder, who gave it up only here.
   */
  reason: "taken" | "resting" | "reserved" | "claiming" | "on-ens" | null;
  /** When a resting name becomes free, or when to look again at one that is being claimed. */
  freeAt: string | null;
  /** Whether it may be on ENS. What it answers there is on Ethereum: see ens.ts. */
  ens: boolean;
  holder: {
    address: Address;
    since: string;
    /** Whether any wallet on the holder's account has a god. */
    godMode: boolean;
    /** Gods in this wallet alone. */
    godCount: number;
    gods: { id: number; thumbnail: string }[];
  } | null;
}

export interface MyName {
  name: string;
  address: Address;
  since: string;
}

/** What gaia-api tells the signed-in person about their own. */
export interface MyNames {
  /** Oldest first: usually one. */
  names: MyName[];
  /** Names they gave up, the last one first. Until freeAt, only they can take them. */
  givenUp: { name: string; freeAt: string }[];
  /** The one of those that others can have as soon as they give up one more, if any. */
  makesWay: string | null;
  /** Names they have a voucher for and may be taking over on ENS right now. */
  claiming: string[];
}

/** Lets one wallet put one name on ENS, until the deadline in seconds since 1970. */
export interface Voucher {
  name: string;
  wallet: Address;
  deadline: number;
  voucher: `0x${string}`;
}

/**
 * How the stone shows a name. A free one is only drawn on, between guide lines, the way
 * a stonecutter lays out letters. A held one is cut and painted red, like Roman
 * inscriptions were. One that nobody can have now is cut but bare.
 */
export type Lettering = "drawn" | "painted" | "bare";

export const letteringOf = (record: Pick<NameRecord, "available" | "holder">): Lettering =>
  record.holder ? "painted" : record.available ? "drawn" : "bare";

/** The page of a name. */
export const pathOf = (name: string) => `/${encodeURIComponent(name)}.gaia`;

/** The name in the address of its page, as typed; null for any other address. */
export function nameInPath(pathname: string): string | null {
  const text = /^\/([^/]+)\.gaia\/?$/i.exec(pathname)?.[1];
  if (!text) return null;
  try {
    return decodeURIComponent(text);
  } catch {
    // Broken encoding. It has a % in it, which no name has.
    return text;
  }
}

/** About how wide a name is in the stone's letters, in em. Sets their size before any font has loaded. */
export function widthOf(name: string): number {
  let width = 0;
  for (const letter of name) {
    if (/[\p{Mark}\u200d]/u.test(letter)) continue;
    if (/\p{Extended_Pictographic}/u.test(letter)) width += 1.4;
    else if (
      /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(letter)
    )
      width += 1.05;
    else if (/[mw]/.test(letter)) width += 1;
    else if (/[ijl1'’-]/.test(letter)) width += 0.5;
    else width += 0.76;
  }
  return width;
}

/** The width of ".gaia". */
export const SUFFIX_WIDTH = 2.95;
