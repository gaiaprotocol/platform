import type { God, Person } from "@gaiaprotocol/personas";
import type { Ref } from "@gaiaprotocol/personas/backstage";
import type { Address } from "viem";
import type { Env } from "../env.ts";
import { thumbnailUrl } from "../gods/images.ts";
import { operatorWallets, ourWallets } from "../ours.ts";
import { borrowersOf } from "./guests.ts";

/** Who someone is for others: a god, and the name of the wallet that holds it. */
export interface Face extends Pick<Person, "god" | "name" | "official"> {
  /** The wallet with that god. It never leaves this API. */
  wallet: string | null;
  /** They run Gaia, whether or not everyone may know. Nor does this. */
  ours: boolean;
}

/** Whoever gets what is dressed here. */
export interface Reader {
  account: string | null;
  /**
   * Whose names they get. A name is something that someone wrote, too, so whoever is covered gets
   * only their own. Before Personas opens, there is nobody here but the people who run Gaia, so
   * everyone gets theirs and no others. Those are in our database already.
   */
  names: "all" | "ours" | "own";
}

interface GodRow {
  token_id: number;
  type: God["type"];
  gender: God["gender"];
  parts: string;
  image: string;
}

const godOf = ({ token_id, type, gender, parts, image }: GodRow): God => ({
  id: token_id,
  type,
  gender,
  parts: JSON.parse(parts) as God["parts"],
  image: thumbnailUrl(image),
});

/*
 * One line for each account: the god that they chose, if they still hold it, or else the first god
 * of their first wallet with a name, or of their first. Some hold hundreds of gods, so this only
 * looks for the first of each wallet, which the index has right at hand.
 */
const FACES = `
WITH mine AS (
  SELECT users.id, wallets.created_at, wallets.address AS wallet, names.name,
    (SELECT token_id FROM gods WHERE token_id = users.face AND owner = wallets.address) AS chosen,
    (SELECT min(token_id) FROM gods WHERE owner = wallets.address) AS first
  FROM json_each(?1) AS asked
  JOIN users ON users.id = asked.value
  JOIN wallets ON wallets.user_id = users.id
  LEFT JOIN names ON names.address = wallets.address
), best AS (
  SELECT id, wallet, name, coalesce(chosen, first) AS god, row_number() OVER (
    PARTITION BY id ORDER BY chosen IS NULL, first IS NULL, name IS NULL, created_at
  ) AS place FROM mine
)
SELECT best.id AS account, best.wallet, best.name,
  gods.token_id, gods.type, gods.gender, gods.parts, gods.image,
  EXISTS (
    SELECT 1 FROM wallets WHERE user_id = best.id AND address IN (SELECT value FROM json_each(?2))
  ) AS official,
  EXISTS (
    SELECT 1 FROM wallets WHERE user_id = best.id AND address IN (SELECT value FROM json_each(?3))
  ) AS ours
FROM best LEFT JOIN gods ON gods.token_id = best.god WHERE place = 1`;

type FaceRow = Partial<GodRow> & {
  account: string;
  wallet: string;
  name: string | null;
  official: number;
  ours: number;
};

/** Faces rarely change, and every timeline needs many of them. */
const FRESH = 60_000;
const MOST_KNOWN = 2_000;
const known = new Map<string, { at: number; face: Face }>();

/** Someone has just changed how others see them. */
export const forgetFace = (account: string) => void known.delete(account);

/** The gods that guests borrow, by the accounts of the guests. Only an operator can lend one. */
async function loansTo(
  env: Env,
  accounts: readonly string[],
): Promise<Map<string, { god: God; wallet: string }>> {
  const loans = borrowersOf(env);
  if (!loans.length || !accounts.length) return new Map();
  const { results } = await env.DB.prepare(
    `SELECT wallets.user_id AS account, wallets.address AS wallet,
       gods.token_id, gods.type, gods.gender, gods.parts, gods.image
     FROM json_each(?1) AS loan
     JOIN wallets ON wallets.address = loan.value ->> 'wallet'
     JOIN gods ON gods.token_id = loan.value ->> 'god'
     WHERE wallets.user_id IN (SELECT value FROM json_each(?2))
       AND gods.owner IN (SELECT value FROM json_each(?3))`,
  )
    .bind(
      JSON.stringify(loans),
      JSON.stringify(accounts),
      JSON.stringify([...(operatorWallets(env) ?? [])]),
    )
    .all<GodRow & { account: string; wallet: string }>();
  return new Map(
    results.map((row) => [row.account, { god: godOf(row), wallet: row.wallet }] as const),
  );
}

/** How others see these accounts. */
export async function facesOf(env: Env, accounts: Iterable<string>): Promise<Map<string, Face>> {
  const now = Date.now();
  const faces = new Map<string, Face>();
  const missing = new Set<string>();
  for (const account of accounts) {
    const one = known.get(account);
    if (one && now - one.at < FRESH) faces.set(account, one.face);
    else missing.add(account);
  }
  if (!missing.size) return faces;
  const { results } = await env.DB.prepare(FACES)
    .bind(
      JSON.stringify([...missing]),
      JSON.stringify([...(operatorWallets(env) ?? [])]),
      JSON.stringify(ourWallets(env)),
    )
    .all<FaceRow>();
  const without = results.filter(({ token_id }) => token_id == null).map(({ account }) => account);
  const loans = await loansTo(env, without);
  if (known.size > MOST_KNOWN) known.clear();
  for (const { account, wallet, name, official, ours, ...god } of results) {
    const own = god.token_id == null ? undefined : godOf(god as GodRow);
    const { god: shown = null, wallet: holds = null } = own
      ? { god: own, wallet }
      : (loans.get(account) ?? {});
    const face: Face = {
      god: shown,
      wallet: holds,
      // A name tells who holds the god, so without one it says nothing.
      name: own ? name : null,
      official: Boolean(official),
      ours: Boolean(ours),
    };
    faces.set(account, face);
    known.set(account, { at: now, face });
  }
  return faces;
}

/** Gods that someone shows, by their numbers. */
export async function godsCalled(env: Env, ids: Iterable<number>): Promise<Map<number, God>> {
  const asked = [...new Set(ids)];
  if (!asked.length) return new Map();
  const { results } = await env.DB.prepare(
    `SELECT token_id, type, gender, parts, image FROM gods
     WHERE token_id IN (SELECT value FROM json_each(?))`,
  )
    .bind(JSON.stringify(asked))
    .all<GodRow>();
  return new Map(results.map((row) => [row.token_id, godOf(row)]));
}

/** Nobody has a face any more when their account is gone, or when they hold no god. */
export const personFrom = (
  { id, account }: Ref,
  faces: ReadonlyMap<string, Face>,
  reader: Reader,
): Person => {
  const face = account === null ? undefined : faces.get(account);
  const getsName =
    reader.names === "all" ||
    account === reader.account ||
    (reader.names === "ours" && face?.ours === true);
  return {
    id,
    god: face?.god ?? null,
    name: (getsName && face?.name) || null,
    official: face?.official ?? false,
  };
};

export interface Holder {
  /** Undefined when the wallet has never signed in, or when whoever did shows another one. */
  account: string | undefined;
  wallet: Address | null;
  god: God;
  /** The name of the wallet. */
  name: string | null;
}

/** Who holds a god, or borrows it. Undefined when there is no such god. */
export async function holderOf(env: Env, id: number): Promise<Holder | undefined> {
  const row = await env.DB.prepare(
    `SELECT gods.token_id, gods.type, gods.gender, gods.parts, gods.image, gods.owner AS wallet,
       wallets.user_id AS account, names.name
     FROM gods
     LEFT JOIN wallets ON wallets.address = gods.owner
     LEFT JOIN names ON names.address = gods.owner
     WHERE gods.token_id = ?`,
  )
    .bind(id)
    .first<GodRow & { wallet: Address | null; account: string | null; name: string | null }>();
  if (!row) return;
  const { wallet, name } = row;
  const god = godOf(row);
  const isOperators = wallet !== null && operatorWallets(env)?.has(wallet);
  const guest = isOperators ? borrowersOf(env).find((loan) => loan.god === id) : undefined;
  const borrower =
    guest &&
    (await env.DB.prepare("SELECT user_id AS account FROM wallets WHERE address = ?")
      .bind(guest.wallet)
      .first<{ account: string }>());
  if (borrower) return { account: borrower.account, wallet: guest.wallet, god, name: null };
  // That someone has more wallets is nobody's business. Only the one that they show leads to them.
  const { account } = row;
  const isShown = account !== null && (await showsWallet(env, account, wallet));
  return { account: isShown ? account : undefined, wallet, god, name };
}

async function showsWallet(env: Env, account: string, wallet: string | null): Promise<boolean> {
  const isShown = async () => (await facesOf(env, [account])).get(account)?.wallet === wallet;
  if (await isShown()) return true;
  // They may have chosen another face a moment ago.
  forgetFace(account);
  return isShown();
}

/** How many of someone's other gods their page shows. */
const SHOWN = 12;

/** Other gods in the wallet that holds one. */
export async function godsWith(env: Env, id: number): Promise<{ gods: God[]; held: number }> {
  const inWallet = "owner = (SELECT owner FROM gods WHERE token_id = ?1)";
  const [some, all] = await env.DB.batch<GodRow & { n: number }>([
    env.DB.prepare(
      `SELECT token_id, type, gender, parts, image FROM gods
       WHERE ${inWallet} AND token_id <> ?1 ORDER BY token_id LIMIT ?2`,
    ).bind(id, SHOWN),
    env.DB.prepare(`SELECT count(*) AS n FROM gods WHERE ${inWallet}`).bind(id),
  ]);
  return { gods: (some?.results ?? []).map(godOf), held: all?.results[0]?.n ?? 0 };
}

/** The accounts of wallets with these names. */
export async function accountsNamed(env: Env, names: readonly string[]): Promise<string[]> {
  if (!names.length) return [];
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT wallets.user_id AS account FROM names
     JOIN wallets ON wallets.address = names.address
     WHERE names.name IN (SELECT value FROM json_each(?))`,
  )
    .bind(JSON.stringify(names))
    .all<{ account: string }>();
  return results.map(({ account }) => account);
}

/** Those whose names begin with something, the shortest first. */
export async function accountsLike(env: Env, start: string, count: number): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT wallets.user_id AS account, min(length(names.name)) AS long FROM names
     JOIN wallets ON wallets.address = names.address
     WHERE names.name >= ?1 AND names.name < ?1 || char(1114111)
     GROUP BY account ORDER BY long LIMIT ?2`,
  )
    .bind(start, count)
    .all<{ account: string }>();
  return results.map(({ account }) => account);
}
