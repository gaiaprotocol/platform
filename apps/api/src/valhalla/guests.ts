import type { Env } from "../env.ts";
import { Guests, isOperator } from "../ours.ts";

const guestsOf = (env: Env) => new Guests(env.VALHALLA_GUESTS);

/** Whether nobody can come into Valhalla but the people who run Gaia. */
export const isRehearsal = (env: Env) => guestsOf(env).areOurs;

export const borrowersOf = (env: Env) => guestsOf(env).borrowers;

/**
 * Whether Valhalla is open for someone. A deployment opens it for nobody but the operators and
 * their guests, so that they can try it before everyone else comes.
 */
export function isInvited(env: Env, wallets: readonly string[]): boolean {
  const guests = guestsOf(env);
  return guests.has("everyone") || isOperator(env, wallets) || guests.hasOneOf(wallets);
}
