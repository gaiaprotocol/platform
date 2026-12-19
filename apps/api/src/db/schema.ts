import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** Look of each The Gods NFT. The token URI on chain resolves to this data. */
export const gods = sqliteTable("gods", {
  tokenId: integer("token_id").primaryKey(),
  type: text().notNull(),
  gender: text().notNull(),
  parts: text({ mode: "json" }).$type<Record<string, string>>().notNull(),
  /** Object key in the god-images bucket. */
  image: text().notNull(),
});
