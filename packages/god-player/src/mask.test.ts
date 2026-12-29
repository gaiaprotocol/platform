import { describe, expect, it } from "vitest";
import { FACES, kindOf, viewOfEyes } from "./faces.ts";
import { drawMask, movedWith, type Pen, type Place } from "./mask.ts";
import type { View } from "./renderer.ts";

const REST: Place = { a: 1, b: 0, c: 0, d: 1, worldX: 10, worldY: 20 };
const near = (actual: readonly number[], expected: readonly number[]) =>
  actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i] ?? Number.NaN, 5));

describe("movedWith", () => {
  it("leaves a point where it is while the bone does not move", () => {
    near(movedWith(REST, REST)([3, 4]), [3, 4]);
  });

  it("takes a point along when the bone moves and turns", () => {
    const moved = { ...REST, worldX: 15, worldY: 18 };
    near(movedWith(REST, moved)([3, 4]), [8, 2]);
    // A quarter turn to the left around where the bone starts.
    const turned = { ...REST, a: 0, b: -1, c: 1, d: 0 };
    near(movedWith(REST, turned)([12, 20]), [10, 22]);
  });

  it("undoes how the bone was turned when the point was measured", () => {
    const tilted = { a: 0.8, b: -0.6, c: 0.6, d: 0.8, worldX: 5, worldY: 5 };
    near(movedWith(tilted, tilted)([-7, 31]), [-7, 31]);
    near(movedWith(tilted, REST)(movedWith(REST, tilted)([-7, 31])), [-7, 31]);
  });
});

describe("viewOfEyes", () => {
  it("puts the eyes where they should be, in the shape of the box", () => {
    const view = viewOfEyes("stone-man", { width: 1_000, height: 300 }, { width: 700 });
    const [x, y] = FACES["stone-man"].eyes;
    expect(view.width / view.height).toBeCloseTo(1_000 / 300, 5);
    expect((x - view.x) / view.width).toBeCloseTo(0.5, 5);
    expect((view.y + view.height - y) / view.height).toBeCloseTo(0.42, 5);
  });
});

it("knows the kind of a god", () => {
  expect(kindOf({ type: "Water", gender: "Woman" })).toBe("water-woman");
});

describe("drawMask", () => {
  /** Keeps every place that a path goes to. */
  function pen() {
    const places: [number, number][] = [];
    const add = (...at: number[]) => {
      for (let i = 0; i < at.length; i += 2) places.push([at[i] as number, at[i + 1] as number]);
    };
    const path: Pen = { moveTo: add, lineTo: add, bezierCurveTo: add, closePath: () => {} };
    return { path, places };
  }
  const size = { width: 600, height: 300 };
  const onFace = (view: View, lifted: number) => {
    const [whole, rim] = [pen(), pen()];
    const face = FACES["water-woman"];
    drawMask({ face, rest: REST, head: REST, view, size, lifted }, whole.path, rim.path);
    return { whole: whole.places, rim: rim.places };
  };
  const view = viewOfEyes("water-woman", size, { width: 640 });

  it("covers the right half of the picture and has its edge on the nose", () => {
    const { whole, rim } = onFace(view, 0);
    expect(Math.max(...whole.map(([x]) => x))).toBeGreaterThan(size.width);
    expect(Math.min(...whole.map(([, y]) => y))).toBeLessThan(0);
    expect(Math.max(...whole.map(([, y]) => y))).toBeGreaterThan(size.height);
    // The left half of the face stays free.
    expect(Math.min(...whole.map(([x]) => x))).toBeGreaterThan(size.width * 0.4);
    // The edges are drawn as a line, and the frame of the picture is not one of them.
    expect(Math.max(...rim.map(([x]) => x))).toBeLessThan(size.width);
  });

  it("is out of the picture once it is lifted", () => {
    const { whole } = onFace(view, 1);
    expect(Math.min(...whole.map(([x]) => x))).toBeGreaterThan(size.width);
  });
});
