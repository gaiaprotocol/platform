import { readFileSync } from "node:fs";
import catalog from "../data/catalog.json" with { type: "json" };

/** What a sparrow wears, by trait: { Background: "Sky blue", Beak: "Pigeon", … }. */
export type Sparrow = Readonly<Record<string, string>>;

interface Condition {
  trait: string;
  is: string[];
}

interface Trait {
  name: string;
  when?: Condition;
  parts: { value: string; layer: string; when?: Condition }[];
}

export const SUPPLY = 8001;

/** The traits, from the bottom layer to the top one. */
export const traits: readonly Trait[] = catalog;

/** Every sparrow. The place in the list is its number. */
export const sparrows: readonly Sparrow[] = readSparrows();

/**
 * The pictures that make up a sparrow, from bottom to top. The same trait can have a
 * picture for each color of feathers, and an item is drawn only while the wings hold it.
 */
export function layersOf(sparrow: Sparrow): string[] {
  const fits = (when?: Condition) => !when || when.is.includes(sparrow[when.trait] ?? "");
  return traits.flatMap(({ name, when, parts }) => {
    const value = sparrow[name];
    if (value === undefined || !fits(when)) return [];
    const part = parts.find((part) => part.value === value && fits(part.when));
    if (!part) throw new Error(`No picture for ${name}: ${value}`);
    return part.layer;
  });
}

function readSparrows(): Sparrow[] {
  const file = readFileSync(new URL("../data/sparrows.csv", import.meta.url), "utf8");
  const [head = "", ...rows] = file.trimEnd().split("\n");
  const [, ...names] = head.split(",");
  return rows.map((row, line) => {
    const [id, ...values] = row.split(",");
    if (Number(id) !== line || values.length !== names.length)
      throw new Error(`Line ${line + 2} of sparrows.csv is not sparrow ${line}`);
    return Object.fromEntries(
      names.flatMap((name, i) => (values[i] ? [[name, values[i]] as const] : [])),
    );
  });
}
