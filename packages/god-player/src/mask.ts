import type { FacePlaces, Point } from "./faces.ts";
import type { View } from "./renderer.ts";
import type { Bone } from "./skeleton.ts";

/** Where a bone is and how it is turned. */
export type Place = Pick<Bone, "a" | "b" | "c" | "d" | "worldX" | "worldY">;

export const placeOf = ({ a, b, c, d, worldX, worldY }: Place): Place => ({
  a,
  b,
  c,
  d,
  worldX,
  worldY,
});

/** Takes a point that was measured with a bone in one place to where the bone has it in another. */
export function movedWith(from: Place, to: Place): (point: Point) => Point {
  const size = from.a * from.d - from.b * from.c || 1;
  return ([x, y]) => {
    const [dx, dy] = [x - from.worldX, y - from.worldY];
    // First as the bone sees it, which stays the same, and then back out into the world.
    const own = [(dx * from.d - dy * from.b) / size, (dy * from.a - dx * from.c) / size] as const;
    return [to.a * own[0] + to.b * own[1] + to.worldX, to.c * own[0] + to.d * own[1] + to.worldY];
  };
}

/** What a path needs to be able to do. */
export type Pen = Pick<Path2D, "moveTo" | "lineTo" | "bezierCurveTo" | "closePath">;

/** Further than anything that is ever shown. */
const FAR = 40;

/** Draws a smooth line through all of the points. */
function lineThrough(pen: Pen, points: readonly Point[]) {
  for (let i = 0; i < points.length - 1; i++) {
    const [from, to] = [points[i] as Point, points[i + 1] as Point];
    const before = points[i - 1] ?? from;
    const after = points[i + 2] ?? to;
    pen.bezierCurveTo(
      from[0] + (to[0] - before[0]) / 6,
      from[1] + (to[1] - before[1]) / 6,
      to[0] - (after[0] - from[0]) / 6,
      to[1] - (after[1] - from[1]) / 6,
      ...to,
    );
  }
}

export interface MaskOnFace {
  face: FacePlaces;
  /** Where the head was when the face was measured, and where it is now. */
  rest: Place;
  head: Place;
  view: View;
  /** The size of the picture in pixels. */
  size: { width: number; height: number };
  /** 0 while the mask is on, 1 once it has gone out of the picture on the right. */
  lifted: number;
}

/**
 * Draws half a mask over a face: everything to the right of the middle of the face, but for a hole
 * that the eye looks through. `whole` gets its shape, and `rim` its edges alone.
 */
export function drawMask(
  { face, rest, head, view, size, lifted }: MaskOnFace,
  whole: Pen,
  rim: Pen = whole,
) {
  const scale = size.width / view.width;
  const move = movedWith(rest, head);
  const slide = lifted * (view.width * 0.75 + 60);
  const at = (point: Point): Point => {
    const [x, y] = move(point);
    return [(x + slide - view.x) * scale, (view.y + view.height - y - slide * 0.05) * scale];
  };

  const middle = face.middle.map(at);
  const [top, bottom] = [middle[0], middle.at(-1)];
  if (!top || !bottom) return;
  for (const pen of new Set([whole, rim])) {
    pen.moveTo(top[0], Math.min(top[1], 0) - FAR);
    pen.lineTo(...top);
    lineThrough(pen, middle);
    pen.lineTo(bottom[0], Math.max(bottom[1], size.height) + FAR);
  }
  const right = Math.max(bottom[0], top[0], size.width) + FAR;
  whole.lineTo(right, size.height + FAR);
  whole.lineTo(right, -FAR);
  whole.closePath();

  const { eye } = face;
  const [cos, sin] = [Math.cos(eye.turned), Math.sin(eye.turned)];
  /** A place around the eye, where 1 is as far as it reaches. */
  const by = (across: number, up: number): Point => {
    const [x, y] = [across * eye.width, up * eye.height];
    return at([eye.at[0] + x * cos - y * sin, eye.at[1] + x * sin + y * cos]);
  };
  // An almond that rises to its outer corner.
  for (const pen of new Set([whole, rim])) {
    pen.moveTo(...by(-1, -0.1));
    pen.bezierCurveTo(...by(-0.5, 0.95), ...by(0.35, 1.25), ...by(1.12, 0.45));
    pen.bezierCurveTo(...by(0.85, -0.7), ...by(-0.2, -1.2), ...by(-1, -0.1));
    pen.closePath();
  }
}

/** The colors of the mask. */
export interface MaskPaint {
  /** What white and black turn into under it. */
  light: string;
  dark: string;
  /** Its edges, and the shadow that it throws on the face. */
  rim: string;
  shadow: string;
}

/**
 * Paints the mask over a picture of the god that is already there. `picture` draws the same picture
 * again: under the mask it shows in the two colors of the paint.
 */
export function paintMask(
  context: CanvasRenderingContext2D,
  on: MaskOnFace,
  paint: MaskPaint,
  picture: () => void,
) {
  const [whole, rim] = [new Path2D(), new Path2D()];
  drawMask(on, whole, rim);
  const { width, height } = on.size;
  const scale = width / on.view.width;

  context.save();
  context.shadowColor = paint.shadow;
  context.shadowBlur = 22 * scale;
  context.shadowOffsetX = -5 * scale;
  context.shadowOffsetY = 5 * scale;
  context.fillStyle = paint.dark;
  context.fill(whole, "evenodd");
  context.restore();

  context.save();
  context.clip(whole, "evenodd");
  picture();
  const wash = (how: GlobalCompositeOperation, color: string) => {
    context.globalCompositeOperation = how;
    context.fillStyle = color;
    context.fillRect(0, 0, width, height);
  };
  wash("saturation", "#777");
  wash("multiply", paint.light);
  wash("screen", paint.dark);
  context.restore();

  context.save();
  context.strokeStyle = paint.rim;
  context.lineWidth = Math.max(1, 1.5 * scale);
  context.stroke(rim);
  context.restore();
}
