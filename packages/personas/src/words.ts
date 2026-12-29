/*
 * What is in a post besides words: links, #tags and @names. The server and the app read posts the
 * same way, so that what looks like a tag is one.
 */

export type Part =
  | { kind: "text" | "link"; text: string }
  /** `tag` is how the tag is called everywhere, however it was written here. */
  | { kind: "tag"; text: string; tag: string }
  /** `name` is without the @ and without .gaia. */
  | { kind: "name"; text: string; name: string };

const LINK = /https?:\/\/[^\s<>"]+/gi;

/** A # and at least one letter, among letters, digits and lines, which nothing stands right before. */
const TAG = String.raw`(?<![\p{L}\p{M}\p{N}_&/#])[#＃](?<tag>[\p{N}_]*[\p{L}\p{M}][\p{L}\p{M}\p{N}_]*)`;
/**
 * Names can have letters of any alphabet and emoji. Korean goes on right after a name, so .gaia
 * says where it ends.
 */
const NAME = String.raw`(?<![\p{L}\p{M}\p{N}_/@])@(?<name>[\p{L}\p{M}\p{N}\p{Extended_Pictographic}\u200D\uFE0F-]{1,32})(?:\.gaia(?![a-z\d]))?`;
const MARKED = new RegExp(`${TAG}|${NAME}`, "giu");

const LONGEST_TAG = 50;

/** How a tag is called: the same with capitals and without, and however its letters are put together. */
export const nameOfTag = (tag: string) => tag.normalize("NFKC").toLowerCase();

/** Where a link leads, or undefined when it leads nowhere. */
export function addressIn(link: string): URL | undefined {
  try {
    return new URL(link);
  } catch {
    return undefined;
  }
}

/** What ends a sentence is not part of the link in it, nor is a bracket that opened before it. */
function withoutEnd(link: string): string {
  const end = link.at(-1) ?? "";
  const opened = end === ")" && link.split("(").length >= link.split(")").length;
  return /[.,;:!?'")\]}*_]/.test(end) && !opened ? withoutEnd(link.slice(0, -1)) : link;
}

function marksIn(text: string): Part[] {
  const parts: Part[] = [];
  let from = 0;
  for (const { 0: found, index, groups } of text.matchAll(MARKED)) {
    const tag = groups?.["tag"];
    const name = groups?.["name"];
    if (tag !== undefined && [...tag].length > LONGEST_TAG) continue;
    if (index > from) parts.push({ kind: "text", text: text.slice(from, index) });
    if (tag !== undefined) parts.push({ kind: "tag", text: found, tag: nameOfTag(tag) });
    else if (name !== undefined) parts.push({ kind: "name", text: found, name });
    from = index + found.length;
  }
  if (from < text.length) parts.push({ kind: "text", text: text.slice(from) });
  return parts;
}

/** Takes a post apart. Put together again, the texts of all parts are the post. */
export function partsOf(text: string): Part[] {
  const parts: Part[] = [];
  let from = 0;
  for (const { 0: found, index } of text.matchAll(LINK)) {
    const link = withoutEnd(found);
    if (!addressIn(link)) continue;
    parts.push(...marksIn(text.slice(from, index)), { kind: "link", text: link });
    from = index + link.length;
  }
  parts.push(...marksIn(text.slice(from)));
  return parts;
}

const firstOf = (found: string[], most: number) => [...new Set(found)].slice(0, most);

/** The first few tags in a post, each once. */
export const tagsIn = (text: string, most: number) =>
  firstOf(
    partsOf(text).flatMap((part) => (part.kind === "tag" ? [part.tag] : [])),
    most,
  );

/** The first few names in a post, each once, as they were written. */
export const namesIn = (text: string, most: number) =>
  firstOf(
    partsOf(text).flatMap((part) => (part.kind === "name" ? [part.name] : [])),
    most,
  );
