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

/**
 * Whether Valhalla is open for someone. A deployment opens it for nobody but the operators and
 * their guests, so that they can try it before everyone else comes.
 */
export function isInvited(env: Env, wallets: readonly string[]): boolean {
  const guests = (env.VALHALLA_GUESTS ?? "").split(",").map((guest) => guest.trim().toLowerCase());
  return (
    guests.includes("everyone") ||
    isOperator(env, wallets) ||
    wallets.some((wallet) => guests.includes(wallet.toLowerCase()))
  );
}

/** Marks the browser of an operator. */
export function coverOperators(c: AppContext, wallets: readonly string[]) {
  if (!isOperator(c.env, wallets)) return;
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
