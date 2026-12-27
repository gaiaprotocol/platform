import type { Visitor } from "@gaiaprotocol/valhalla/visitor";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { gods, names, users, wallets } from "../db/schema.ts";
import type { Env } from "../env.ts";
import { thumbnailUrl } from "../gods/images.ts";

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

/** Closes Valhalla on one sign-in, or on all of the account. Signing out works without it too. */
export async function leaveValhalla(env: Env, account: string, session?: string) {
  try {
    await env.VALHALLA?.signOut(account, session);
  } catch (error) {
    console.error(`Leaving Valhalla: ${error instanceof Error ? error.name : "failed"}`);
  }
}

/** Tells Valhalla who holds a god, so that those who sold theirs lose their seat. */
export async function keepSeats(env: Env) {
  if (!env.VALHALLA) return;
  const madeAt = Date.now();
  const accounts = await drizzle(env.DB).all<{ id: string }>(sql`
SELECT DISTINCT user_id AS id FROM wallets WHERE address IN (SELECT owner FROM gods)`);
  await env.VALHALLA.keepOnly(
    accounts.map(({ id }) => id),
    madeAt,
  );
}
