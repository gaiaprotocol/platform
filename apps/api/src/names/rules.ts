import { normalize } from "viem/ens";

export const MAX_LENGTH = 32;

/** Digits that pass for a letter at a glance. */
const LOOK_ALIKES: Record<string, string> = {
  a: "4",
  e: "3",
  i: "1",
  l: "1",
  o: "0",
  s: "5",
  t: "7",
};
const spelled = (word: string) =>
  [...word].map((letter) => `[${letter}${LOOK_ALIKES[letter] ?? ""}]`).join("");
const anyOf = (words: string[]) => `(?:${words.map(spelled).join("|")})`;

/** Gaia itself, also with an l for the i. A name with one of these anywhere in it would pass for ours. */
const GAIA = new RegExp(anyOf(["gaia", "galaprotocol", "가이아"]));

/** Gaia's apps, its staff and addresses of its own. A name of nothing else would pass for ours too. */
const OURS = anyOf([
  "gods",
  "godmode",
  "names",
  "personas",
  "protocol",
  "valhalla",
  "admin",
  "administrator",
  "help",
  "mod",
  "moderator",
  "official",
  "operator",
  "security",
  "service",
  "staff",
  "support",
  "team",
  "api",
  "app",
  "null",
  "root",
  "undefined",
  "www",
  "고객센터",
  "고객지원",
  "공식",
  "관리자",
  "운영자",
  "운영진",
  "운영팀",
]);
/** What can stand around those without making them someone else's, as in customer-support-24. */
const AROUND = `(?:${anyOf(["the", "real", "account", "care", "center", "customer", "desk", "계정"])}|\\d)*`;
const ONLY_OURS = new RegExp(`^${AROUND}(?:${OURS}s?${AROUND})+$`);

/**
 * Whether nobody may take this name, because it would pass for Gaia itself. Accents, hyphens,
 * emoji and digits for letters do not make it another one. A wallet of ours can still get it,
 * by hand: see the README.
 */
export function isReserved(name: string): boolean {
  const letters = name
    .normalize("NFD")
    .replaceAll(/[^\p{L}\p{N}]/gu, "")
    .normalize("NFC");
  return GAIA.test(letters) || ONLY_OURS.test(letters);
}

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
