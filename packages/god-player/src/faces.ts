import type { View } from "./renderer.ts";

/** A character of The Gods. All gods of one kind share a skeleton and wear different skins. */
export type Kind = `${"fire" | "water" | "stone"}-${"man" | "woman"}`;

export const kindOf = ({ type, gender }: { type: string; gender: string }) =>
  `${type}-${gender}`.toLowerCase() as Kind;

/** A place in skeleton units, y up. */
export type Point = readonly [x: number, y: number];

/** Where things are in a face, while the head is as it is when the idle animation begins. */
export interface FacePlaces {
  /** Halfway between the eyes. */
  eyes: Point;
  /**
   * Down the middle of the face, from the hair along the bridge of the nose and over the lips to
   * the neck. Half a mask ends here.
   */
  middle: readonly Point[];
  /** The eye on our right: its middle, half of its width and height, and how far it is turned, in radians. */
  eye: { at: Point; width: number; height: number; turned: number };
}

/*
 * Read off the characters with a grid laid over them. The parts that gods can have for their eyes
 * and faces, 96 in all, are drawn in the same place on every god of a kind, so this fits them all.
 */
export const FACES: Record<Kind, FacePlaces> = {
  "water-woman": {
    eyes: [0, 167],
    middle: [
      [-2, 340],
      [-14, 240],
      [-4, 168],
      [26, 112],
      [30, 78],
      [10, 48],
      [2, -31],
      [-10, -140],
    ],
    eye: { at: [77, 168], width: 42, height: 25, turned: 0 },
  },
  "water-man": {
    eyes: [1, 166],
    middle: [
      [-2, 340],
      [-14, 240],
      [-4, 166],
      [26, 110],
      [30, 72],
      [10, 36],
      [0, -63],
      [-12, -170],
    ],
    eye: { at: [75, 166], width: 42, height: 23, turned: 0 },
  },
  "fire-woman": {
    eyes: [80, 157],
    middle: [
      [62, 330],
      [72, 235],
      [92, 162],
      [118, 100],
      [116, 66],
      [84, 25],
      [66, -63],
      [52, -170],
    ],
    eye: { at: [153, 147], width: 36, height: 24, turned: -0.14 },
  },
  "fire-man": {
    eyes: [92, 177],
    middle: [
      [66, 340],
      [76, 250],
      [98, 180],
      [124, 122],
      [126, 92],
      [96, 46],
      [70, -46],
      [56, -160],
    ],
    eye: { at: [155, 170], width: 36, height: 24, turned: -0.12 },
  },
  "stone-man": {
    eyes: [119, 195],
    middle: [
      [104, 350],
      [118, 270],
      [142, 192],
      [164, 140],
      [160, 104],
      [122, 70],
      [99, -80],
      [86, -190],
    ],
    eye: { at: [168, 195], width: 22, height: 15, turned: 0 },
  },
  "stone-woman": {
    eyes: [118, 131],
    middle: [
      [100, 330],
      [116, 235],
      [138, 138],
      [158, 92],
      [152, 60],
      [114, 25],
      [96, -54],
      [82, -170],
    ],
    eye: { at: [164, 125], width: 22, height: 16, turned: -0.1 },
  },
};

/** The head and the shoulders, for small round pictures. */
export const PORTRAIT: View = { x: -300, y: -110, width: 600, height: 600 };

/**
 * A view that is `width` units wide, has the shape of a box, and has the eyes in a certain place:
 * so many of its widths from the left, and of its heights from the top.
 */
export function viewOfEyes(
  kind: Kind,
  box: { width: number; height: number },
  { width, across = 0.5, down = 0.42 }: { width: number; across?: number; down?: number },
): View {
  const [x, y] = FACES[kind].eyes;
  const height = (width * box.height) / box.width;
  return { x: x - width * across, y: y - height * (1 - down), width, height };
}
