import { getCookie, setCookie } from "hono/cookie";
import { type Address, isAddress } from "viem";
import type { Env } from "./env.ts";
import type { AppContext } from "./http.ts";

/*
 * The people who run Gaia do not read what others write in our apps, not even with a god of
 * their own (see AGENTS.md). So Valhalla and Personas never send it to them. That holds for their
 * accounts, and for every browser that one of these accounts has ever been signed in on, whoever
 * signs in there later.
 */
const COOKIE = "gaia_covered";
/** As long as browsers keep a cookie. Every visit starts it over. */
const LIFETIME = 400 * 24 * 60 * 60;

const listIn = (list = "") => list.split(",").map((one) => one.trim().toLowerCase());

/** The wallets of the operators in lowercase. Undefined when they are not set, or not right. */
export function operatorWallets(env: Env): Set<Address> | undefined {
  const all = listIn(env.OPERATOR_WALLETS);
  return all.every((address) => isAddress(address)) ? new Set(all) : undefined;
}

export const isOperator = (env: Env, wallets: readonly string[]) => {
  const operators = operatorWallets(env);
  return wallets.some((wallet) => operators?.has(wallet.toLowerCase() as Address));
};

interface Guest {
  /** The god it borrows, if it does. */
  god: number | undefined;
  /** It is another wallet of someone who runs Gaia. */
  ours: boolean;
}

/** Those who can come into an app before everyone can, as its secret lists them. */
export class Guests {
  /** By their wallets in lowercase, or by a word such as "everyone". */
  private readonly all: Map<string, Guest>;
  /** Something is said to be a wallet of ours, and is no wallet. */
  readonly hasMistake: boolean;

  constructor(list: string | undefined) {
    let hasMistake = false;
    this.all = new Map(
      (list ?? "").split(",").map((guest): [string, Guest] => {
        const [who = "", god] = guest.split("=").map((part) => part.trim().toLowerCase());
        const wallet = who.replace(/^ours:\s*/, "");
        const ours = wallet !== who && isAddress(wallet);
        hasMistake ||= guest.toLowerCase().includes("ours:") && !ours;
        return [wallet, { god: god ? Number(god) : undefined, ours }];
      }),
    );
    this.hasMistake = hasMistake;
  }

  has = (word: string) => this.all.has(word);
  hasOneOf = (wallets: readonly string[]) =>
    wallets.some((wallet) => this.all.has(wallet.toLowerCase()));

  /** Those of them that are other wallets of the people who run Gaia. */
  get ours(): Address[] {
    return [...this.all].flatMap(([wallet, { ours }]) => (ours ? [wallet as Address] : []));
  }

  /**
   * Whether nobody can come in but the people who run Gaia. Everything in the app is their own
   * then, so it covers nothing, and they get to see it the way everyone will.
   */
  get areOurs(): boolean {
    return [...this.all].every(([wallet, { ours }]) => ours || wallet === "");
  }

  /** The guests who borrow a god, so that nobody has to buy or send one to try the app. */
  get borrowers(): { wallet: Address; god: number }[] {
    return [...this.all].flatMap(([wallet, { god }]) =>
      god !== undefined && isAddress(wallet) ? [{ wallet, god }] : [],
    );
  }
}

/**
 * All wallets of the people who run Gaia: the operators', and others of theirs. Those stay ours
 * whoever can come into an app, so they have a list of their own.
 */
export const ourWallets = (env: Env): Address[] => [
  ...(operatorWallets(env) ?? []),
  ...listIn(env.OUR_WALLETS).filter((wallet) => isAddress(wallet)),
  ...new Guests(env.VALHALLA_GUESTS).ours,
  ...new Guests(env.PERSONAS_GUESTS).ours,
];

/**
 * Whether we know all of these wallets. With a mistake in one of the lists, someone who runs Gaia
 * would be like anyone else, and nobody would notice. So our apps let nobody in then.
 */
export const knowsOurs = (env: Env): boolean =>
  operatorWallets(env) !== undefined &&
  listIn(env.OUR_WALLETS).every((wallet) => wallet === "" || isAddress(wallet));

/** Whether our apps cover what others write for an account with these wallets. */
export const isOurs = (env: Env, wallets: readonly string[]) => {
  const ours = ourWallets(env);
  return wallets.some((wallet) => ours.includes(wallet.toLowerCase() as Address));
};

/** From now on this browser is covered, whoever signs in there. */
export const coverBrowser = (c: AppContext) =>
  setCookie(c, COOKIE, "1", {
    prefix: "host",
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    maxAge: LIFETIME,
  });

/** Marks the browser of someone who runs Gaia. */
export function coverOperators(c: AppContext, wallets: readonly string[]) {
  if (isOurs(c.env, wallets)) coverBrowser(c);
}

export const isCoveredBrowser = (c: AppContext) => getCookie(c, COOKIE, "host") !== undefined;
