import { readFileSync } from "node:fs";
import { categoriesOf, ELEMENTS, GENDERS } from "@gaiaprotocol/gods";
import { expect, it } from "vitest";

interface Animation {
  skins: {
    name: string;
    attachments?: Record<string, Record<string, { name?: string; path?: string }>>;
  }[];
}

/** Parts that move with other pictures than their still image has. */
const OTHER_PICTURES = [
  // The still image is an empty layer, and the animation has no picture at all.
  "Fire Man Hair/Bald",
  "Water Man Onepiece/None",
  "Water Man Hair/None",
  // Effects that the animation draws from pictures of its own.
  "Fire Man Face/Psionic",
  "Fire Woman Face/Psionic",
  "Fire Woman Face/Eye Beam",
  // Mistakes in the animation files: these gods move with the mouth or hair of another part.
  "Water Man Mouth/Smile",
  "Water Woman Mouth/Gold Evil",
  "Water Woman Hair/Long Wavy",
];

const withoutFolder = (path: string) => path.replace(/^[^/]+\//, "");

/**
 * Which picture of its category a path means. It is 5 for "6-front-acce/5.png",
 * for "acce/5" and for a piece like "acce/5_1".
 */
const picture = (path: string) =>
  withoutFolder(path)
    .replace(/\.png$/, "")
    .replace(/_\d+$/, "")
    .replace(/\d+$/, (digits) => String(Number(digits)));

// The two lists of names were written apart. When one of them slips by a line, a
// god wears one thing in its still image and another as soon as it moves.
it.each(ELEMENTS.flatMap((type) => GENDERS.map((gender) => [type, gender] as const)))(
  "moves a %s %s with the pictures of its still image",
  (type, gender) => {
    const file = `../public/animations/god-${type}-${gender}.json`.toLowerCase();
    const { skins } = JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8")) as Animation;
    const others: string[] = [];
    for (const category of categoriesOf(type, gender)) {
      // The one background of Fire and Stone is part of the animation, not a skin.
      if (category.name === "Background" && category.parts.length === 1) continue;
      for (const part of category.parts) {
        if (!part.images) continue;
        const name = `${category.name}/${part.name}`;
        const skin = skins.find((candidate) => candidate.name === name);
        expect(skin, name).toBeDefined();
        const moving = Object.values(skin?.attachments ?? {}).flatMap((slot) =>
          Object.entries(slot).map(([key, { path, name: own }]) => picture(path ?? own ?? key)),
        );
        if (!part.images.some((layer) => moving.includes(picture(withoutFolder(layer.path)))))
          others.push(`${type} ${gender} ${name}`);
      }
    }
    const known = OTHER_PICTURES.filter((name) => name.startsWith(`${type} ${gender} `));
    expect(others.toSorted()).toEqual(known.toSorted());
  },
);
