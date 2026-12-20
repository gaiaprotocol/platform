import fireMan from "./catalog/fire-man.json" with { type: "json" };
import fireWoman from "./catalog/fire-woman.json" with { type: "json" };
import stoneMan from "./catalog/stone-man.json" with { type: "json" };
import stoneWoman from "./catalog/stone-woman.json" with { type: "json" };
import waterMan from "./catalog/water-man.json" with { type: "json" };
import waterWoman from "./catalog/water-woman.json" with { type: "json" };

export const TOTAL_SUPPLY = 3333;
export const ELEMENTS = ["Fire", "Water", "Stone"] as const;
export const GENDERS = ["Man", "Woman"] as const;
export type Element = (typeof ELEMENTS)[number];
export type Gender = (typeof GENDERS)[number];

/** One image layer of a part, 1024×1024, drawn in ascending draw order. */
export interface Layer {
  path: string;
  drawOrder: number;
}

export interface Part {
  name: string;
  /** Share of the original mint, for parts that were rare. */
  percent?: number;
  images?: Layer[];
  /** The part only fits when another trait has one of these values. */
  condition?: { part: string; values: string[] };
}

export interface Category {
  name: string;
  parts: Part[];
}

/** What decides how a god looks. `parts` maps a category to a part name. */
export interface Look {
  type: Element;
  gender: Gender;
  parts: Record<string, string>;
}

const catalogs: Record<Element, Record<Gender, Category[]>> = {
  Fire: { Man: fireMan, Woman: fireWoman },
  Stone: { Man: stoneMan, Woman: stoneWoman },
  Water: { Man: waterMan, Woman: waterWoman },
};

export const isElement = (value: unknown): value is Element => ELEMENTS.includes(value as Element);
export const isGender = (value: unknown): value is Gender => GENDERS.includes(value as Gender);

/** The categories a god of this element and gender is made of, in catalog order. */
export const categoriesOf = (type: Element, gender: Gender): Category[] => catalogs[type][gender];

function fits(part: Part, look: Look): boolean {
  if (!part.condition) return true;
  const { part: on, values } = part.condition;
  const value = on === "Type" ? look.type : on === "Gender" ? look.gender : look.parts[on];
  return value !== undefined && values.includes(value);
}

/** Parts of a category that fit the rest of this look. */
export const partsFor = (category: Category, look: Look): Part[] =>
  category.parts.filter((part) => fits(part, look));

/**
 * The parts this look actually shows. Some minted gods carry names the catalog
 * does not know (an old name, or a trait of another element); those draw
 * nothing, exactly as in their current images.
 */
export function shownParts(look: Look): Map<string, Part> {
  const shown = new Map<string, Part>();
  for (const category of categoriesOf(look.type, look.gender)) {
    const part = partsFor(category, look).find(
      (candidate) => candidate.name === look.parts[category.name],
    );
    if (part) shown.set(category.name, part);
  }
  return shown;
}

/** Image layers to stack for this look, bottom first. Paths start with the element. */
export function layersOf(look: Look): Layer[] {
  const folder = look.type.toLowerCase();
  return [...shownParts(look).values()]
    .flatMap((part) => part.images ?? [])
    .map((layer) => ({ path: `${folder}/${layer.path}`, drawOrder: layer.drawOrder }))
    .sort((a, b) => a.drawOrder - b.drawOrder);
}

/** Skins to put on the animated character, named "Category/Part" like in the animation files. */
export const skinsOf = (look: Look): string[] =>
  [...shownParts(look)].map(([category, part]) => `${category}/${part.name}`);

export type LookChange = { ok: true; parts: Record<string, string> } | { ok: false; error: string };

/**
 * Checks a holder's new choice of parts. Element and gender stay as minted. Every
 * category needs a part that exists and fits the rest of the new look; a part the
 * catalog does not know may stay only if it is the god's current one. Some gods
 * were minted without a category at all (many water gods have no Back Hair); it
 * may stay absent. Traits that do not belong to this element are left out.
 */
export function changeLook(current: Look, requested: Record<string, unknown>): LookChange {
  const parts: Record<string, string> = {};
  for (const category of categoriesOf(current.type, current.gender)) {
    const value = requested[category.name];
    if (value === undefined && !(category.name in current.parts)) continue;
    if (typeof value !== "string") return { ok: false, error: `Choose a ${category.name}` };
    parts[category.name] = value;
  }
  const next: Look = { ...current, parts };
  for (const category of categoriesOf(current.type, current.gender)) {
    const value = parts[category.name];
    if (value === undefined) continue;
    const fitting = partsFor(category, next).some((part) => part.name === value);
    if (!fitting && value !== current.parts[category.name]) {
      return { ok: false, error: `${value} is not a ${category.name} this god can wear` };
    }
  }
  return { ok: true, parts };
}
