import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** Look of each The Gods NFT. The token URI on chain resolves to this data. */
export const gods = sqliteTable("gods", {
  tokenId: integer("token_id").primaryKey(),
  type: text().notNull(),
  gender: text().notNull(),
  parts: text({ mode: "json" }).$type<Record<string, string>>().notNull(),
  /** Object key in the god-images bucket. */
  image: text().notNull(),
});

/** A person. Holds nothing that identifies them beyond the wallets they signed in with. */
export const users = sqliteTable("users", {
  id: text().primaryKey(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  /** Last answer from the chain, refreshed when it gets old. */
  godMode: integer("god_mode", { mode: "boolean" }),
  godCheckedAt: integer("god_checked_at", { mode: "timestamp_ms" }),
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

/** One-time numbers that go into the message a wallet signs. */
export const nonces = sqliteTable("nonces", {
  nonce: text().primaryKey(),
  purpose: text({ enum: ["sign-in", "link-wallet"] }).notNull(),
  /** Set when the nonce is for adding a wallet to this account. */
  userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});
