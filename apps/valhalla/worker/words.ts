import { cleanLine, cleanLines, lengthOf, Refused } from "@gaiaprotocol/social/words";
import { LIMITS } from "@gaiaprotocol/valhalla";

/** The text of a message as we keep it, or undefined when nothing is left. */
export function cleanText(text: string): string | undefined {
  const clean = cleanLines(text);
  if (lengthOf(clean) > LIMITS.text)
    throw new Refused(`A message has at most ${LIMITS.text.toLocaleString("en")} characters.`);
  return clean || undefined;
}

export function cleanTitle(title: string): string {
  const clean = cleanLine(title);
  if (!clean) throw new Refused("Give the group a name.");
  if (lengthOf(clean) > LIMITS.title)
    throw new Refused(`The name of a group has at most ${LIMITS.title} characters.`);
  return clean;
}

const LINE = 32;

/** About how many lines a text takes on a phone, for the bars that stand in for it. */
export const linesOf = (text: string | undefined) =>
  text === undefined
    ? 1
    : Math.min(
        6,
        text
          .split("\n")
          .reduce((lines, line) => lines + Math.max(1, Math.ceil(lengthOf(line) / LINE)), 0),
      );
