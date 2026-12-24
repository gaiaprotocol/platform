import { normalize } from "viem/ens";

export const MAX_LENGTH = 32;

/** Words that would pass for Gaia itself, for its staff, or for an address of its own. */
const RESERVED = new Set([
  "gaia",
  "gaiaprotocol",
  "gaianames",
  "gaiawar",
  "gods",
  "thegods",
  "godmode",
  "names",
  "personas",
  "valhalla",
  "admin",
  "administrator",
  "helpdesk",
  "moderator",
  "official",
  "security",
  "staff",
  "support",
  "team",
  "api",
  "app",
  "null",
  "root",
  "undefined",
  "www",
]);

/** Whether nobody may take this name. Hyphens do not make a reserved word another one. */
export const isReserved = (name: string) => RESERVED.has(name.replaceAll(/[-_]/g, ""));

export type ParsedName = { ok: true; name: string } | { ok: false; error: string };

const refuse = (error: string): ParsedName => ({ ok: false, error });

/**
 * Reads a name as someone typed it, with or without .gaia. The letters follow the
 * rules of ENS (ENSIP-15): capitals become small, and look-alike letters from
 * different scripts do not mix. A name has no dots, so that each one can also be
 * the first part of an ENS name.
 */
export function parseName(input: string): ParsedName {
  const typed = input.trim().replace(/\.gaia$/i, "");
  if (!typed) return refuse("Type a name first");
  let name: string;
  try {
    name = normalize(typed);
  } catch {
    return refuse("This name has a character, or a mix of characters, that names cannot have");
  }
  if (!name) return refuse("Type a name first");
  if (name.includes(".")) return refuse("A name cannot have a dot in it");
  if ([...name].length > MAX_LENGTH)
    return refuse(`A name can have up to ${MAX_LENGTH} characters`);
  return { ok: true, name };
}
