import { readFileSync } from "node:fs";
import { parseAtlas, Skeleton, type SkeletonData } from "@gaiaprotocol/god-player";
import { categoriesOf, type Element, ELEMENTS, type Gender, GENDERS } from "@gaiaprotocol/gods";
import { expect, it } from "vitest";

/** The animation files of an element and gender. */
function animation(type: Element, gender: Gender) {
  const read = (extension: string) => {
    const file = `../public/animations/god-${type}-${gender}.${extension}`.toLowerCase();
    return readFileSync(new URL(file, import.meta.url), "utf8");
  };
  return { data: JSON.parse(read("json")) as SkeletonData, pages: parseAtlas(read("atlas")) };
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
    const { skins } = animation(type, gender).data;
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

/**
 * Pieces that the exported files did not have, or had somewhere else. The numbers are where the
 * layers of the still image have them: left, top, right and bottom in its 1024 pixels.
 */
const PLACES: [Element, Gender, string, [number, number, number, number]][] = [
  ["Water", "Man", "Mouth/Smile", [442, 420, 586, 526]],
  ["Water", "Woman", "Mouth/Gold Evil", [456, 411, 568, 497]],
  ["Water", "Woman", "Hair/Long Wavy", [295, 68, 729, 640]],
  // Its end hangs 20 pixels lower, to stay behind the shoulders when it swings.
  ["Water", "Woman", "Back Hair/Long Wavy", [251, 54, 777, 712 + 20]],
  ["Water", "Woman", "Accessory/Scar", [546, 209, 612, 458]],
];

it.each(PLACES)("rests a %s %s's %s where the still image has it", (type, gender, name, place) => {
  const { data, pages } = animation(type, gender);
  const skeleton = new Skeleton({ ...data, animations: { rest: {} } }, pages, [name]);
  skeleton.pose("rest", 0);
  const slots = data.skins.find((skin) => skin.name === name)?.attachments ?? {};
  const across: number[] = [];
  const down: number[] = [];
  for (const slot of Object.keys(slots)) {
    const at = skeleton.slots.find((candidate) => candidate.name === slot) ?? expect.fail(slot);
    // There is none when the atlas does not know the picture.
    const piece = skeleton.attachmentOf(at) ?? expect.fail(`${name} draws nothing in ${slot}`);
    skeleton
      .worldVertices(at, piece)
      .forEach((value, i) => (i % 2 ? down.push(512 - value) : across.push(512 + value)));
  }
  const box = [Math.min(...across), Math.min(...down), Math.max(...across), Math.max(...down)];
  box.forEach((edge, i) => expect(edge, `${box}`).toBeCloseTo(place[i] ?? Number.NaN, 0));
});
