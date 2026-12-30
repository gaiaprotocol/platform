import { type Character, type CharacterFiles, loadCharacter } from "@gaiaprotocol/god-player";
import type { Element, Gender } from "@gaiaprotocol/gods";

/**
 * The day an animation file last changed. Browsers keep these files for a day
 * (public/_headers), and a new date makes them ask again.
 */
const CHANGED = "2026-12-30";

/** The animation files of one element and gender. Water needs three texture pages. */
export function characterFiles(type: Element, gender: Gender): CharacterFiles {
  const name = `/animations/god-${type.toLowerCase()}-${gender.toLowerCase()}`;
  const pages = type === "Water" ? [name, `${name}-2`, `${name}-3`] : [name];
  return {
    skeleton: `${name}.json?${CHANGED}`,
    atlas: `${name}.atlas`,
    pages: pages.map((page) => `${page}.webp`),
  };
}

const loaded = new Map<string, Promise<Character>>();

/** Loads each character once per page, however many players show it. */
export function character(type: Element, gender: Gender): Promise<Character> {
  const key = `${type}-${gender}`;
  let promise = loaded.get(key);
  if (!promise) {
    promise = loadCharacter(characterFiles(type, gender)).catch((error: unknown) => {
      loaded.delete(key);
      throw error;
    });
    loaded.set(key, promise);
  }
  return promise;
}
