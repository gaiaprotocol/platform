import type { Visitor } from "@gaiaprotocol/valhalla/visitor";
import { and, asc, eq, inArray, type SQL } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { hash, liveSessions } from "../auth/session.ts";
import { gods, names, users, wallets } from "../db/schema.ts";
import type { Env } from "../env.ts";
import { thumbnailUrl } from "../gods/images.ts";
import { operatorWallets, ourWallets } from "../ours.ts";
import { isRehearsal as isPersonasRehearsal } from "../personas/guests.ts";
import { borrowersOf, isRehearsal } from "./guests.ts";

/** How many of someone's gods others get to see. */
const SHOWN = 12;

export type Face = Pick<Visitor, "god" | "element" | "image" | "name" | "gods" | "held">;

/**
 * How others see someone: as one god, with the name and the other gods of the wallet that holds
 * it. Their other wallets are not mentioned, because nobody can see that these belong together.
 * Undefined when our copy of the holders has no god of theirs.
 */
export async function faceOf(db: DrizzleD1Database, userId: string): Promise<Face | undefined> {
  const isMine = eq(wallets.userId, userId);
  const [mine, held, [user]] = await db.batch([
    db
      .select({ address: wallets.address, name: names.name })
      .from(wallets)
      .leftJoin(names, eq(names.address, wallets.address))
      .where(isMine)
      .orderBy(asc(wallets.createdAt)),
    db
      .select({ id: gods.tokenId, element: gods.type, image: gods.image, owner: gods.owner })
      .from(gods)
      .where(
        inArray(gods.owner, db.select({ address: wallets.address }).from(wallets).where(isMine)),
      )
      .orderBy(asc(gods.tokenId)),
    db.select({ face: users.face }).from(users).where(eq(users.id, userId)),
  ]);
  const inWallet = (address: string) => held.filter(({ owner }) => owner === address);
  // Until they choose one: the first god of the first wallet with a name, or else of the first.
  const named = mine.filter(({ name }) => name !== null);
  const face =
    held.find(({ id }) => id === user?.face) ??
    [...named, ...mine].flatMap(({ address }) => inWallet(address))[0];
  if (!face) return;
  const { address, name } = mine.find((wallet) => wallet.address === face.owner) ?? {};
  const together = inWallet(address ?? "");
  return {
    god: face.id,
    element: face.element,
    image: thumbnailUrl(face.image),
    name: name ?? null,
    gods: together.slice(0, SHOWN).map(({ id, image }) => ({ id, image: thumbnailUrl(image) })),
    held: together.length,
  };
}

/**
 * The face of a guest who borrows a god. An operator has to hold it, or guests could go about as
 * the god of someone who knows nothing of it. The name of that wallet stays with the operator.
 */
export async function borrowedFace(
  env: Env,
  addresses: readonly string[],
): Promise<Face | undefined> {
  const mine = addresses.map((address) => address.toLowerCase());
  const loan = borrowersOf(env).find(({ wallet }) => mine.includes(wallet));
  if (!loan) return;
  const lenders = [...(operatorWallets(env) ?? [])];
  const god = await drizzle(env.DB)
    .select({ id: gods.tokenId, element: gods.type, image: gods.image })
    .from(gods)
    .where(and(eq(gods.tokenId, loan.god), inArray(gods.owner, lenders)))
    .get();
  if (!god) return;
  const { id, element } = god;
  const image = thumbnailUrl(god.image);
  return { god: id, element, image, name: null, gods: [{ id, image }], held: 1 };
}

/** Nothing else has to wait or fail when an app does not hear of it: `keepSeats` tells it again. */
async function tell(what: string, ...work: (Promise<void> | undefined)[]) {
  for (const result of await Promise.allSettled(work))
    if (result.status === "rejected") {
      const { reason } = result as { reason: unknown };
      console.error(`${what}: ${reason instanceof Error ? reason.name : "failed"}`);
    }
}

/** Closes Valhalla and Personas on one sign-in, or on all of the account. */
export const leaveApps = (env: Env, account: string, session?: string) =>
  tell(
    "Signing out",
    env.VALHALLA?.signOut(account, session),
    env.PERSONAS?.signOut(account, session),
  );

/** An account that has become one of Gaia's gets nothing that others write any more. */
export const coverInApps = (env: Env, account: string) =>
  tell("Covering an account", env.VALHALLA?.cover(account), env.PERSONAS?.cover(account));

/**
 * Tells Valhalla who holds or borrows a god, and Valhalla and Personas which sign-ins there are and
 * which accounts are Gaia's own. They let go of everyone else, whether or not they heard of the
 * change before.
 */
export async function keepSeats(env: Env) {
  if (!env.VALHALLA && !env.PERSONAS) return;
  const madeAt = Date.now();
  const db = drizzle(env.DB);
  const accountsWith = (wallet: SQL) =>
    db.selectDistinct({ id: wallets.userId }).from(wallets).where(wallet);
  const [holders, borrowers, sessions, operators] = await db.batch([
    accountsWith(inArray(wallets.address, db.select({ owner: gods.owner }).from(gods))),
    accountsWith(
      inArray(
        wallets.address,
        borrowersOf(env).map(({ wallet }) => wallet),
      ),
    ),
    liveSessions(db),
    accountsWith(inArray(wallets.address, ourWallets(env))),
  ]);
  const live = sessions.map(({ name }) => name);
  const ours = operators.map(({ id }) => id);
  const told = await Promise.allSettled([
    env.VALHALLA?.compare({
      madeAt,
      holders: [...new Set([...holders, ...borrowers].map(({ id }) => id))],
      sessions: live,
      operators: ours,
      rehearsal: isRehearsal(env),
    }),
    env.PERSONAS?.compare({ madeAt, ours, sessions: live, rehearsal: isPersonasRehearsal(env) }),
  ]);
  // One of them must hear of it also when the other does not answer. Then the job has failed.
  for (const result of told) if (result.status === "rejected") throw result.reason;
}

/** What tells wallets apart, without their addresses. */
export const namesFor = (addresses: readonly string[]) =>
  Promise.all(
    addresses.map(async (address) =>
      (await hash(`Valhalla ${address.toLowerCase()}`)).slice(0, 32),
    ),
  );
