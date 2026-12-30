import { describe, expect, it } from "vitest";
import {
  categoriesOf,
  changeLook,
  ELEMENTS,
  GENDERS,
  layersOf,
  type Look,
  partsFor,
  skinsOf,
} from "./index.ts";

const stoneWoman: Look = {
  type: "Stone",
  gender: "Woman",
  parts: {
    Body: "Chiton",
    Face: "Intellectual",
    Hair: "Pontiff",
    Hand: "Elegant",
    Background: "Background",
    "Front Accessory": "None",
    "Background Accessory": "None",
  },
};

describe("the catalog", () => {
  it.each(ELEMENTS.flatMap((type) => GENDERS.map((gender) => [type, gender] as const)))(
    "%s %s has a background and only well-formed layers",
    (type, gender) => {
      const categories = categoriesOf(type, gender);
      expect(categories.map((c) => c.name)).toContain("Background");
      for (const category of categories) {
        expect(new Set(category.parts.map((p) => p.name)).size).toBe(category.parts.length);
        for (const part of category.parts) {
          for (const layer of part.images ?? []) {
            expect(layer.path).toMatch(/^(?!.*\.\.)[\w-]+(\/[\w-]+)*\.png$/);
            expect(Number.isFinite(layer.drawOrder)).toBe(true);
          }
        }
      }
    },
  );
});

describe("layersOf", () => {
  it("stacks the layers of the chosen parts, bottom first, inside the element's folder", () => {
    const layers = layersOf(stoneWoman);
    expect(layers.length).toBeGreaterThan(3);
    expect(layers.every((l) => l.path.startsWith("stone/"))).toBe(true);
    expect(layers.map((l) => l.drawOrder)).toEqual(
      layers.map((l) => l.drawOrder).toSorted((a, b) => a - b),
    );
  });

  it("draws nothing for a name the catalog does not know", () => {
    const withOldName = {
      ...stoneWoman,
      parts: { ...stoneWoman.parts, "Front Accessory": "Olive Branch" },
    };
    expect(layersOf(withOldName)).toEqual(layersOf(stoneWoman));
  });

  // Until 2026-12-30 these names were one line off, and a blindfold drew a wreath.
  it.each([
    ["Gold Laurel Wreath", 3],
    ["Laurel Wreath", 4],
    ["Blindfold", 5],
    ["Glasses", 6],
    ["Sun Glasses", 7],
    ["White Mask", 8],
  ])("gives a Stone Woman with %s picture %i", (name, picture) => {
    const look = { ...stoneWoman, parts: { ...stoneWoman.parts, "Front Accessory": name } };
    expect(layersOf(look).map((l) => l.path)).toContain(`stone/woman/6-front-acce/${picture}.png`);
  });

  it("puts the ring of a Water Woman on her hair, not under it", () => {
    const parts = { Hair: "Black Long", Accessory: "Head Ring" };
    const top = layersOf({ type: "Water", gender: "Woman", parts }).map((l) => l.path);
    expect(top).toEqual(["water/woman/hair/black/0.png", "water/woman/acce/19.png"]);
  });
});

describe("partsFor", () => {
  // There is no picture of a flower for a Stone Woman. The god that has one keeps
  // the wreath that its animation always showed.
  it("offers a Stone Woman no flower, unless she has it", () => {
    const category = categoriesOf("Stone", "Woman").find((c) => c.name === "Front Accessory");
    const offered = (look: Look) => partsFor(category ?? expect.fail(), look).map((p) => p.name);
    const flower = { ...stoneWoman, parts: { ...stoneWoman.parts, "Front Accessory": "Flower" } };
    expect(offered(stoneWoman)).not.toContain("Flower");
    expect(offered(flower)).toContain("Flower");
    expect(skinsOf(flower)).toContain("Front Accessory/Flower");
  });
});

describe("skinsOf", () => {
  it("names the skins of the animated character", () => {
    expect(skinsOf(stoneWoman)).toEqual(
      expect.arrayContaining(["Body/Chiton", "Face/Intellectual", "Hair/Pontiff", "Hand/Elegant"]),
    );
  });
});

describe("changeLook", () => {
  it("accepts the god's own look as it is", () => {
    expect(changeLook(stoneWoman, stoneWoman.parts)).toEqual({ ok: true, parts: stoneWoman.parts });
  });

  it("accepts a new hair from the catalog", () => {
    const hair = categoriesOf("Stone", "Woman")
      .find((c) => c.name === "Hair")
      ?.parts.find((p) => p.name !== "Pontiff");
    const result = changeLook(stoneWoman, { ...stoneWoman.parts, Hair: hair?.name });
    expect(result).toEqual({ ok: true, parts: expect.objectContaining({ Hair: hair?.name }) });
  });

  it("refuses a part that does not exist", () => {
    expect(changeLook(stoneWoman, { ...stoneWoman.parts, Hair: "Mohawk of Doom" })).toMatchObject({
      ok: false,
    });
  });

  it("refuses a missing category or a value that is not text", () => {
    const { Hair: _, ...withoutHair } = stoneWoman.parts;
    expect(changeLook(stoneWoman, withoutHair)).toMatchObject({ ok: false });
    expect(changeLook(stoneWoman, { ...stoneWoman.parts, Hair: 7 })).toMatchObject({ ok: false });
  });

  it("lets a god keep an old part name, but not pick one", () => {
    const old = {
      ...stoneWoman,
      parts: { ...stoneWoman.parts, "Front Accessory": "Olive Branch" },
    };
    expect(changeLook(old, old.parts)).toMatchObject({ ok: true });
    expect(changeLook(stoneWoman, old.parts)).toMatchObject({ ok: false });
  });

  it("lets a category stay absent when the god was minted without it, and fills it when asked", () => {
    const backHair = categoriesOf("Water", "Man").find((c) => c.name === "Back Hair");
    const look: Look = {
      type: "Water",
      gender: "Man",
      parts: Object.fromEntries(
        categoriesOf("Water", "Man")
          .filter((c) => c.name !== "Back Hair")
          .map((c) => [c.name, c.parts.find((p) => !p.condition)?.name ?? ""]),
      ),
    };
    expect(changeLook(look, look.parts)).toEqual({ ok: true, parts: look.parts });
    const someHair = backHair?.parts.find((p) => !p.condition)?.name;
    expect(changeLook(look, { ...look.parts, "Back Hair": someHair })).toMatchObject({ ok: true });
    const full = { ...look, parts: { ...look.parts, "Back Hair": someHair ?? "" } };
    expect(changeLook(full, look.parts)).toMatchObject({ ok: false });
  });

  it("drops traits that belong to another element", () => {
    const mixed = { ...stoneWoman, parts: { ...stoneWoman.parts, Wing: "None" } };
    const result = changeLook(mixed, mixed.parts);
    expect(result.ok && Object.keys(result.parts)).not.toContain("Wing");
  });

  it("enforces parts that only fit other parts", () => {
    const waterWoman = categoriesOf("Water", "Woman");
    const outer = waterWoman.find((c) => c.name === "Outer");
    const conditional = outer?.parts.find((p) => p.condition?.part === "Onepiece");
    expect(conditional).toBeDefined();
    const onepieces = waterWoman.find((c) => c.name === "Onepiece")?.parts ?? [];
    const fitting = onepieces.find((p) => conditional?.condition?.values.includes(p.name));
    const clashing = onepieces.find((p) => !conditional?.condition?.values.includes(p.name));
    const look: Look = {
      type: "Water",
      gender: "Woman",
      parts: Object.fromEntries(waterWoman.map((c) => [c.name, c.parts[0]?.name ?? ""])),
    };
    const choose = (onepiece?: string) =>
      changeLook(look, { ...look.parts, Onepiece: onepiece, Outer: conditional?.name });
    expect(choose(fitting?.name)).toMatchObject({ ok: true });
    expect(choose(clashing?.name)).toMatchObject({ ok: false });
  });
});
