import {
  Crowd,
  type Face,
  kindOf,
  type Kind,
  loadCharacter,
  PORTRAIT,
  type View,
  viewOfEyes,
} from "@gaiaprotocol/god-player";
import { type Look, skinsOf } from "@gaiaprotocol/gods";
import { type RefObject, useEffect, useRef, useState } from "react";

/**
 * The day an animation file last changed, as in apps/gods/src/lib/characters.ts, where these files
 * come from. Browsers keep them for a week (public/_headers), and a new value makes them ask again.
 * All files of a god carry it, because an old one next to a new one draws gods without a mouth.
 */
const CHANGED = "2026-12-30-2";

const load = (kind: Kind) => {
  const name = `/animations/god-${kind}`;
  const pages = kind.startsWith("water") ? [name, `${name}-2`, `${name}-3`] : [name];
  return loadCharacter({
    skeleton: `${name}.json?${CHANGED}`,
    atlas: `${name}.atlas?${CHANGED}`,
    pages: pages.map((page) => `${page}.webp?${CHANGED}`),
  });
};

/** Whether someone asked their browser to use little data. Then the gods stay still pictures. */
const savesData = () =>
  (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;
const likesStillness = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

let crowd: Crowd | undefined;
const theCrowd = () =>
  (crowd ??= new Crowd({
    load: savesData() ? undefined : load,
    // Our purple in light and shadow, as in the logo.
    mask: {
      light: "#ba80ff",
      dark: "#2b0d48",
      rim: "rgba(236, 212, 255, .7)",
      shadow: "rgba(12, 2, 24, .75)",
    },
    ground: [8, 6, 11],
  }));

/** What to show of a god in a box of this size. */
export type Aim = (kind: Kind, box: { width: number; height: number }) => View;

export const portrait: Aim = () => PORTRAIT;
/** So many units across, with the eyes so far from the left and from the top. */
export const eyes =
  (width: number, across?: number, down?: number): Aim =>
  (kind, box) =>
    viewOfEyes(kind, box, {
      width,
      ...(across === undefined ? {} : { across }),
      ...(down === undefined ? {} : { down }),
    });

export interface Alive {
  canvas: RefObject<HTMLCanvasElement | null>;
  face: RefObject<Face | undefined>;
  /** Whether there is something to see in the canvas. */
  isDrawn: boolean;
}

/**
 * Brings a god to life in a canvas. `still` draws its picture there until it moves. Without that
 * the canvas stays empty, for where there is a picture behind it. One that is `asleep` does not
 * load anything.
 */
export function useAlive(
  god: Look & { id: number; image: string },
  aim: Aim,
  {
    masked = false,
    still = false,
    asleep = false,
  }: { masked?: boolean; still?: boolean; asleep?: boolean } = {},
): Alive {
  const canvas = useRef<HTMLCanvasElement>(null);
  const face = useRef<Face>(undefined);
  const [isDrawn, setDrawn] = useState(false);
  const { id, image } = god;
  useEffect(() => {
    // A small still picture of a god is as good as its thumbnail, which is there already.
    if (!canvas.current || asleep || (!still && likesStillness())) return;
    const kind = kindOf(god);
    const made = theCrowd().show(canvas.current, {
      kind,
      skins: skinsOf(god),
      view: (width, height) => aim(kind, { width, height }),
      masked,
      drawn: () => setDrawn(true),
      ...(still ? { still: image } : {}),
    });
    face.current = made;
    return () => made.leave();
    // The god is the same one for as long as it has the same picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, image, masked, still, asleep]);
  return { canvas, face, isDrawn };
}
