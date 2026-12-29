import type { Env } from "../env.ts";
import { Guests, isOperator } from "../ours.ts";

const guestsOf = (env: Env) => new Guests(env.PERSONAS_GUESTS);

/** Whether nobody can come into Personas but the people who run Gaia. */
export const isRehearsal = (env: Env) => guestsOf(env).areOurs;

export const borrowersOf = (env: Env) => guestsOf(env).borrowers;

/**
 * Whether Personas is open for someone. It opens in steps: for the operators and their guests, for
 * everyone who holds a god, and for everyone.
 */
export function isInvited(env: Env, wallets: readonly string[], holdsGod: boolean): boolean {
  const guests = guestsOf(env);
  if (guests.has("everyone") || (holdsGod && guests.has("holders"))) return true;
  return isOperator(env, wallets) || guests.hasOneOf(wallets);
}
