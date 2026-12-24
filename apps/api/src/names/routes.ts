import { Hono } from "hono";
import { isAddress } from "viem";
import { currentUserId } from "../auth/session.ts";
import type { ChainReader } from "../chain.ts";
import type { Env } from "../env.ts";
import { type AppContext, db, isRecord, readableAnywhere, signInFirst } from "../http.ts";
import { dropName, myNames, readName, searchNames, takeName, type TakeResult } from "./names.ts";
import { parseName } from "./rules.ts";

/** Public reads: who holds a name, and which names have some text in them. */
export const nameRoutes = new Hono<{ Bindings: Env }>()
  .use("/names", readableAnywhere)
  .use("/names/*", readableAnywhere)
  .get("/names", async (c) => {
    const parsed = parseName(c.req.query("q") ?? "");
    c.header("Cache-Control", "no-cache");
    // Text that cannot be a name is not part of one either.
    return c.json({ names: parsed.ok ? await searchNames(db(c), parsed.name) : [] });
  })
  .get("/names/:name", async (c) => {
    const parsed = parseName(c.req.param("name"));
    if (!parsed.ok) return c.json({ error: parsed.error }, 400);
    c.header("Cache-Control", "no-cache");
    return c.json(await readName(db(c), parsed.name));
  });

/** The signed-in person's own name. Mounted at /me/names, behind the account guards. */
export const myNameRoutes = (chain: ChainReader) =>
  new Hono<{ Bindings: Env }>()
    .get("/", async (c) => {
      const userId = await currentUserId(c, db(c));
      if (!userId) return signInFirst(c);
      return c.json(await myNames(db(c), userId));
    })
    .put("/:name", async (c) => {
      const userId = await currentUserId(c, db(c));
      if (!userId) return signInFirst(c);
      const { success } = await c.env.SAVE_LIMIT.limit({ key: `names:${userId}` });
      if (!success) return c.json({ error: "Too many changes. Try again in a minute." }, 429);
      const parsed = parseName(c.req.param("name"));
      if (!parsed.ok) return c.json({ error: parsed.error }, 400);
      const body: unknown = await c.req.json().catch(() => ({}));
      const address = isRecord(body) ? body.address : undefined;
      if (address !== undefined && !(typeof address === "string" && isAddress(address)))
        return c.json({ error: "The address to point to is not a wallet address" }, 400);
      const { name } = parsed;
      const result = await takeName({ db: db(c), chain, userId, name, address });
      if (result.kind !== "saved") return refusal(c, result);
      return c.json(await myNames(db(c), userId));
    })
    .delete("/:name", async (c) => {
      const userId = await currentUserId(c, db(c));
      if (!userId) return signInFirst(c);
      const parsed = parseName(c.req.param("name"));
      if (!parsed.ok || !(await dropName(db(c), userId, parsed.name)))
        return c.json({ error: "This name is not on your account" }, 404);
      return c.json(await myNames(db(c), userId));
    });

function refusal(c: AppContext, result: Exclude<TakeResult, { kind: "saved" }>) {
  switch (result.kind) {
    case "no-god":
      return c.json({ error: "None of the wallets on your account holds a god" }, 403);
    case "reserved":
      return c.json({ error: "This name is reserved" }, 403);
    case "taken":
      return c.json({ error: "Someone else holds this name" }, 409);
    case "resting":
      return c.json(
        {
          error: "Its last holder gave this name up a short while ago",
          freeAt: result.freeAt.toISOString(),
        },
        409,
      );
    case "wallet-has-name":
      return c.json({ error: "This wallet already has a name" }, 409);
    case "changed-meanwhile":
      return c.json({ error: "Something changed while we saved. Look again and retry." }, 409);
    case "not-your-wallet":
      return c.json({ error: "This wallet is not on your account" }, 400);
    case "chain-down":
      return c.json(
        { error: "Could not reach Ethereum to check who holds a god. Try again." },
        503,
      );
  }
}
