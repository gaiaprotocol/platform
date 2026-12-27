import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** Look of each The Gods NFT. The token URI on chain resolves to this data. */
export const gods = sqliteTable(
  "gods",
  {
    tokenId: integer("token_id").primaryKey(),
    type: text().notNull(),
    gender: text().notNull(),
    parts: text({ mode: "json" }).$type<Record<string, string>>().notNull(),
    /** Object key of the full image in the god-images bucket. Its thumbnail has the same key ending in .jpg. */
    image: text().notNull(),
    /** Lowercase holder address, copied from the chain every ten minutes. */
    owner: text().$type<`0x${string}`>(),
    /** When the holder last changed the look. */
    changedAt: integer("changed_at", { mode: "timestamp_ms" }),
  },
  (table) => [index("gods_owner").on(table.owner)],
);

/**
 * New looks made, counted so that the 5,000 Cloudflare Images transformations
 * that are free a month last the month. Each look costs two.
 */
export const lookCounts = sqliteTable(
  "look_counts",
  {
    /** A UTC day such as 2026-12-20 for one god's count, or a UTC month such as 2026-12 for the total. */
    period: text().notNull(),
    /** A god's token ID, or "all" for the month's total. */
    scope: text().notNull(),
    count: integer().notNull(),
  },
  (table) => [primaryKey({ columns: [table.period, table.scope] })],
);

/** Where repeating jobs got to. */
export const jobs = sqliteTable("jobs", {
  name: text().primaryKey(),
  /** Last block the job has read, for jobs that follow the chain. */
  block: integer(),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }).notNull(),
});

/** A person. Holds nothing that identifies them beyond the wallets they signed in with. */
export const users = sqliteTable("users", {
  id: text().primaryKey(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  /** Last answer from the chain, refreshed when it gets old. */
  godMode: integer("god_mode", { mode: "boolean" }),
  godCheckedAt: integer("god_checked_at", { mode: "timestamp_ms" }),
  /** The token ID of the god they want others to see them as. It counts while they hold it. */
  face: integer(),
});

/** One person can hold several wallets; a wallet belongs to exactly one person. */
export const wallets = sqliteTable(
  "wallets",
  {
    /** Lowercase, so that lookups do not depend on how a client wrote it. */
    address: text().$type<`0x${string}`>().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("wallets_user").on(table.userId)],
);

export const sessions = sqliteTable(
  "sessions",
  {
    /** SHA-256 of the cookie value. The value itself is never stored. */
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("sessions_user").on(table.userId),
    index("sessions_expiry").on(table.expiresAt),
  ],
);

/**
 * A .gaia name. It belongs to a wallet rather than to an account, because the names
 * of the first Gaia Names came with a wallet and nothing else.
 */
export const names = sqliteTable("names", {
  /** Without .gaia, in the form that names/rules.ts gives it. */
  name: text().primaryKey(),
  /** The wallet the name points to, in lowercase. A wallet has at most one name. */
  address: text().$type<`0x${string}`>().notNull().unique(),
  /** When this holder took the name. */
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  /** When the name came to this holder straight from another one, without a rest. */
  takenOverAt: integer("taken_over_at", { mode: "timestamp_ms" }),
});

/** Names that their holder gave up. Others can take one only after it has rested. */
export const givenUpNames = sqliteTable("given_up_names", {
  name: text().primaryKey(),
  /** The wallet that gave it up. Its owner can take the name back any time. */
  address: text().$type<`0x${string}`>().notNull(),
  freeAt: integer("free_at", { mode: "timestamp_ms" }).notNull(),
});

/**
 * Vouchers we signed, each for one wallet to put one name on ENS. The one that was used stays
 * for as long as its wallet has the name there. What became of the others is for the job in
 * names/ens.ts to find out.
 */
export const ensVouchers = sqliteTable(
  "ens_vouchers",
  {
    name: text().notNull(),
    /** The wallet that can use it, in lowercase. */
    wallet: text().$type<`0x${string}`>().notNull(),
    /** Until when it can be used, and some minutes more for every node to have heard that it was. */
    until: integer({ mode: "timestamp_ms" }).notNull(),
    /** Whether the name was not theirs yet, so that it becomes theirs here once they have it on ENS. */
    takesOver: integer("takes_over", { mode: "boolean" }).notNull(),
    /** When the job asks Ethereum about it next. Null once nothing more can come of it. */
    checkAt: integer("check_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    primaryKey({ columns: [table.name, table.wallet] }),
    index("ens_vouchers_wallet").on(table.wallet),
  ],
);

/** One-time numbers that go into the message a wallet signs. */
export const nonces = sqliteTable("nonces", {
  nonce: text().primaryKey(),
  purpose: text({ enum: ["sign-in", "link-wallet"] }).notNull(),
  /** Set when the nonce is for adding a wallet to this account. */
  userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});
