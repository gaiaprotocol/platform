import { Hono } from "hono";
import { getAddress, isAddress } from "viem";
import { currentUserId } from "../auth/session.ts";
import type { ChainReader } from "../chain.ts";
import type { Env } from "../env.ts";
import { type AppContext, db, isRecord, readableAnywhere, signInFirst } from "../http.ts";
import { allowOnEns, signVoucher } from "./ens.ts";
import { dropName, myNames, readName, searchNames, takeName } from "./names.ts";
import { parseName } from "./rules.ts";
import type { Refusal } from "./store.ts";

/** Public reads: who holds a name, and which names have some text in them. */
export const nameRoutes = (chain: ChainReader) =>
  new Hono<{ Bindings: Env }>()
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
      return c.json(await readName(db(c), chain, parsed.name));
    });

/** Slows down someone who keeps changing. */
const mayChange = async (c: AppContext, userId: string) =>
  (await c.env.SAVE_LIMIT.limit({ key: `names:${userId}` })).success;
const tooMany = (c: AppContext) =>
  c.json({ error: "Too many changes. Try again in a minute." }, 429);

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
      if (!(await mayChange(c, userId))) return tooMany(c);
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
    // What a wallet needs to put the name on ENS: see contracts/src/GaiaNames.sol.
    .post("/:name/ens", async (c) => {
      const userId = await currentUserId(c, db(c));
      if (!userId) return signInFirst(c);
      if (!(await mayChange(c, userId))) return tooMany(c);
      const key = c.env.NAMES_SIGNER_KEY;
      if (!key) return c.json({ error: "Names cannot be put on ENS right now" }, 503);
      const parsed = parseName(c.req.param("name"));
      if (!parsed.ok) return c.json({ error: parsed.error }, 400);
      const body: unknown = await c.req.json().catch(() => ({}));
      const wallet = isRecord(body) ? body.wallet : undefined;
      if (!(typeof wallet === "string" && isAddress(wallet)))
        return c.json({ error: "Say which wallet will send the transaction" }, 400);
      const { name } = parsed;
      const result = await allowOnEns({ db: db(c), chain, userId, name, wallet });
      if (result.kind !== "allowed") return refusal(c, result);
      const deadline = Math.floor(result.deadline.getTime() / 1000);
      const claim = { label: name, holder: wallet, deadline: BigInt(deadline) };
      return c.json({ name, wallet, deadline, voucher: await signVoucher(key, claim) });
    })
    .delete("/:name", async (c) => {
      const userId = await currentUserId(c, db(c));
      if (!userId) return signInFirst(c);
      const parsed = parseName(c.req.param("name"));
      if (!parsed.ok || !(await dropName(db(c), userId, parsed.name)))
        return c.json({ error: "This name is not on your account" }, 404);
      return c.json(await myNames(db(c), userId));
    });

type VoucherRefusal = Exclude<Awaited<ReturnType<typeof allowOnEns>>, { kind: "allowed" }>;

function refusal(c: AppContext, result: Refusal | VoucherRefusal) {
  switch (result.kind) {
    case "no-god":
      return c.json({ error: "None of the wallets on your account holds a god" }, 403);
    case "no-god-here":
      return c.json({ error: "This wallet holds no god. Use one that does." }, 403);
    case "reserved":
      return c.json({ error: "Gaia Protocol keeps this name, so that nobody can pose as us" }, 403);
    case "taken":
      return c.json({ error: "Someone else holds this name" }, 409);
    case "too-long":
      return c.json({ error: "Many apps cannot find names this long on ENS" }, 400);
    case "too-many":
      return c.json(
        {
          error: "This wallet can put three other names on ENS already. Try again in an hour.",
          freeAt: result.freeAt.toISOString(),
        },
        409,
      );
    case "not-your-name":
      return c.json({ error: "This name is not on your account" }, 409);
    case "resting":
      return c.json(
        {
          error: "Its last holder gave this name up a short while ago",
          freeAt: result.freeAt.toISOString(),
        },
        409,
      );
    case "claiming":
      return c.json(
        {
          error: "Someone else may be putting this name on ENS right now. Try again in an hour.",
          freeAt: result.freeAt.toISOString(),
        },
        409,
      );
    case "on-ens":
      return c.json(
        {
          error: "Another wallet has this name on ENS, and only that wallet can change it",
          holder: getAddress(result.holder),
        },
        409,
      );
    case "replace-on-ens":
      return c.json(
        { error: "Its last holder left this name on ENS. Take it over there.", onEns: true },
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
