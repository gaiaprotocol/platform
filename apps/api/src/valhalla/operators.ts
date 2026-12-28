import { getCookie, setCookie } from "hono/cookie";
import { type Address, isAddress } from "viem";
import type { Env } from "../env.ts";
import type { AppContext } from "../http.ts";

/*
 * The people who run Gaia do not read what others write in Valhalla, not even with a god of
 * their own (see AGENTS.md). So Valhalla never sends it to them. That holds for their accounts,
 * and for every browser that one of these accounts has ever been signed in on, whoever signs in
 * there later.
 */
const COOKIE = "gaia_covered";
/** As long as browsers keep a cookie. Every visit starts it over. */
const LIFETIME = 400 * 24 * 60 * 60;

/** The wallets of the operators in lowercase. Undefined when they are not set, or not right. */
export function operatorWallets(env: Env): Set<Address> | undefined {
  const all = (env.OPERATOR_WALLETS ?? "")
    .split(",")
    .map((address) => address.trim().toLowerCase());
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

/** The guests, by their wallets in lowercase. */
const guestsOf = (env: Env) =>
  new Map(
    (env.VALHALLA_GUESTS ?? "").split(",").map((guest): [string, Guest] => {
      const [who = "", god] = guest.split("=").map((part) => part.trim().toLowerCase());
      const wallet = who.replace(/^ours:\s*/, "");
      const ours = wallet !== who && isAddress(wallet);
      return [wallet, { god: god ? Number(god) : undefined, ours }];
    }),
  );

/** The wallets of the people who run Gaia: the operators', and those that are only guests. */
export const ourWallets = (env: Env): Address[] => [
  ...(operatorWallets(env) ?? []),
  ...[...guestsOf(env)].flatMap(([wallet, { ours }]) => (ours ? [wallet as Address] : [])),
];

/** Whether Valhalla covers what others write for an account with these wallets. */
export const isOurs = (env: Env, wallets: readonly string[]) => {
  const ours = ourWallets(env);
  return wallets.some((wallet) => ours.includes(wallet.toLowerCase() as Address));
};

/**
 * Whether nobody can come in but the people who run Gaia. Everything in the hall is their own
 * then, so it covers nothing, and they get to see it the way everyone will.
 */
export const isRehearsal = (env: Env) =>
  [...guestsOf(env)].every(([wallet, { ours }]) => ours || wallet === "");

/**
 * Whether Valhalla is open for someone. A deployment opens it for nobody but the operators and
 * their guests, so that they can try it before everyone else comes.
 */
export function isInvited(env: Env, wallets: readonly string[]): boolean {
  const guests = guestsOf(env);
  return (
    guests.has("everyone") ||
    isOperator(env, wallets) ||
    wallets.some((wallet) => guests.has(wallet.toLowerCase()))
  );
}

/** The guests who borrow a god, so that nobody has to buy or send one to try Valhalla. */
export const borrowersOf = (env: Env): { wallet: Address; god: number }[] =>
  [...guestsOf(env)].flatMap(([wallet, { god }]) =>
    god !== undefined && isAddress(wallet) ? [{ wallet, god }] : [],
  );

/** Marks the browser of someone who runs Gaia. */
export function coverOperators(c: AppContext, wallets: readonly string[]) {
  if (!isOurs(c.env, wallets)) return;
  setCookie(c, COOKIE, "1", {
    prefix: "host",
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    maxAge: LIFETIME,
  });
}

export const isCoveredBrowser = (c: AppContext) => getCookie(c, COOKIE, "host") !== undefined;
