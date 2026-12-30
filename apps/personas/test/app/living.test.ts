import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const changedIn = (file: string) =>
  /^const CHANGED = "([^"]+)";$/m.exec(readFileSync(new URL(file, import.meta.url), "utf8"))?.[1];

// Personas shows gods with the animation files of The Gods. When these change, browsers have to ask
// for them again here as well, or they mix old files with new ones.
it("asks for the animation files under the date that The Gods gives them", () => {
  const theGods = changedIn("../../../gods/src/lib/characters.ts");
  expect(theGods).toBeDefined();
  expect(changedIn("../../src/lib/living.ts")).toBe(theGods);
});
