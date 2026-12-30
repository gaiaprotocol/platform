import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { layersOf, sparrows, SUPPLY, traits, type Sparrow } from "../src/sparrows.ts";

const ART = fileURLToPath(new URL("../art", import.meta.url));

test("there are 8,001 sparrows and each wears only parts that exist", () => {
  expect(sparrows).toHaveLength(SUPPLY);
  const known = new Map(
    traits.map(({ name, parts }) => [name, new Set(parts.map((p) => p.value))]),
  );
  for (const sparrow of sparrows) {
    for (const [name, value] of Object.entries(sparrow)) expect(known.get(name)).toContain(value);
    // Throws when a part has no picture for this sparrow's feathers.
    expect(layersOf(sparrow).length).toBeGreaterThanOrEqual(8);
  }
});

test("every layer is in the art folder and every picture there is a layer", () => {
  const files = readdirSync(ART, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".png"))
    .sort();
  const layers = new Set(traits.flatMap(({ parts }) => parts.map((part) => part.layer)));
  expect(files).toEqual([...layers].sort());
});

test("feathers decide which wings and hats are drawn", () => {
  const base: Sparrow = { Background: "White", Wings: "Greet", "Hair Accessory": "Straw hat" };
  expect(layersOf({ ...base, Body: "Brown" })).toContain("9.BROWN WINGS/Greet.png");
  expect(layersOf({ ...base, Body: "Dark brown" })).toContain("9.DARK BROWN WINGS/Greet.png");
});

test("an item is drawn only while the wings hold it", () => {
  // Number 112 has a wand and a ball, but its wings hold only the wand.
  const sparrow = sparrows[112]!;
  expect(sparrow["Hug Item"]).toBeDefined();
  const items = layersOf(sparrow).filter((layer) => /ITEM/.test(layer.split("/")[0]!));
  expect(items).toEqual([`10.HOLD ITEM/${sparrow["Hold Item"]}.png`]);
});
