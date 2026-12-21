import { describe, expect, it } from "vitest";
import { parseAtlas, regionBounds, textureCoord } from "./atlas.ts";
import { bezier, Skeleton, type SkeletonData } from "./skeleton.ts";

const ATLAS = `
page.png
size:100,100
filter:Linear,Linear
scale:0.5
straight
bounds:0,0,20,10
turned
bounds:50,50,20,10
rotate:90
trimmed
bounds:0,20,10,10
offsets:5,0,20,20

second.png
size:64,64
other
bounds:0,0,8,8
`;

const near = (actual: number[], expected: number[]) =>
  actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i] ?? Number.NaN, 5));

describe("parseAtlas", () => {
  it("reads pages, regions, rotation and trimming", () => {
    const [page, second] = parseAtlas(ATLAS);
    expect(page?.width).toBe(100);
    expect([page?.scale, second?.scale]).toEqual([0.5, 1]);
    expect(second?.index).toBe(1);
    expect(page?.regions.get("turned")).toMatchObject({ x: 50, y: 50, w: 20, h: 10, rotate: true });
    expect(page?.regions.get("trimmed")).toMatchObject({ ox: 5, oy: 0, ow: 20, oh: 20 });
    expect(page?.regions.get("straight")).toMatchObject({ ow: 20, oh: 10 });
  });

  it("refuses rotations other than 90°", () => {
    expect(() => parseAtlas("p.png\nsize:8,8\nr\nbounds:0,0,1,1\nrotate:180\n")).toThrow(
      /rotation/,
    );
  });
});

describe("textureCoord", () => {
  const [page] = parseAtlas(ATLAS);
  const region = (name: string) => page?.regions.get(name) ?? expect.fail(name);

  it("maps the corners of an upright region", () => {
    near(textureCoord(region("straight"), 0, 0), [0, 0]);
    near(textureCoord(region("straight"), 1, 1), [0.2, 0.1]);
  });

  it("turns coordinates for a region packed at 90°", () => {
    // The original's top-left corner ends up at the bottom-left of the packed region.
    near(textureCoord(region("turned"), 0, 0), [0.5, 0.7]);
    near(textureCoord(region("turned"), 1, 0), [0.5, 0.5]);
    near(textureCoord(region("turned"), 0, 1), [0.6, 0.7]);
  });

  it("puts trimmed whitespace back", () => {
    // The 10×10 packed image sits 5 px from the left and at the bottom of a 20×20 original.
    near(textureCoord(region("trimmed"), 0.25, 0.5), [0, 0.2]);
    near(textureCoord(region("trimmed"), 0.75, 1), [0.1, 0.3]);
  });
});

describe("regionBounds", () => {
  const all = parseAtlas(`${ATLAS}\nthird.png\nsize:10,10\ndot\nbounds:3,4,1,1\n`);
  const region = (name: string) =>
    all.find((page) => page.regions.has(name))?.regions.get(name) ?? expect.fail(name);

  it("keeps sampling half a texel inside the packed rectangle", () => {
    near(regionBounds(region("straight")), [0.005, 0.005, 0.195, 0.095]);
  });

  it("swaps width and height for a region packed at 90°", () => {
    // 20×10 turned on its side fills 10 texels across and 20 down.
    near(regionBounds(region("turned")), [0.505, 0.505, 0.595, 0.695]);
  });

  it("narrows a one-texel region to that texel's center", () => {
    near(regionBounds(region("dot")), [0.35, 0.45, 0.35, 0.45]);
  });
});

describe("bezier", () => {
  it("passes through both keys", () => {
    expect(bezier(0, 0, 0.3, 0, 0.7, 10, 1, 10, 0)).toBeCloseTo(0);
    expect(bezier(0, 0, 0.3, 0, 0.7, 10, 1, 10, 1)).toBeCloseTo(10);
  });

  it("is a straight line when the handles sit on it", () => {
    expect(bezier(0, 0, 1 / 3, 10 / 3, 2 / 3, 20 / 3, 1, 10, 0.25)).toBeCloseTo(2.5, 4);
  });

  it("eases in when the first handle is flat", () => {
    expect(bezier(0, 0, 0.5, 0, 1, 10, 1, 10, 0.25)).toBeLessThan(2.5);
  });
});

/** A tiny skeleton: root, an arm rotated 90°, a hand on the arm. */
function skeletonData(overrides: Partial<SkeletonData> = {}): SkeletonData {
  return {
    skeleton: { x: -50, y: -50, width: 100, height: 100 },
    bones: [
      { name: "root" },
      { name: "arm", parent: "root", x: 10, rotation: 90 },
      { name: "hand", parent: "arm", x: 5 },
    ],
    slots: [
      { name: "body", bone: "root", attachment: "body" },
      { name: "glove", bone: "hand", attachment: "glove", color: "ffffff80" },
    ],
    skins: [
      {
        name: "default",
        attachments: {
          body: { body: { name: "straight", width: 20, height: 10 } },
          glove: { glove: { name: "other", width: 4, height: 4 } },
        },
      },
      {
        name: "Gloves/Gold",
        attachments: {
          glove: { glove: { name: "turned", width: 4, height: 4, color: "ff0000ff" } },
        },
      },
    ],
    animations: {
      animation: {
        bones: {
          arm: {
            rotate: [{ value: 0 }, { time: 1, value: 90 }],
            translate: [
              { x: 0, y: 0, curve: "stepped" },
              { time: 0.5, x: 2, y: 3 },
            ],
          },
          hand: {
            scale: [
              { x: 1, y: 1 },
              { time: 1, x: 3, y: 1 },
            ],
          },
        },
        slots: {
          glove: {
            attachment: [{ name: "glove" }, { time: 0.75, name: null }],
            rgba: [{ color: "ffffffff" }, { time: 1, color: "00000000" }],
          },
        },
      },
    },
    ...overrides,
  };
}

const pages = parseAtlas(ATLAS);
const slot = (skeleton: Skeleton, name: string) =>
  skeleton.slots.find((s) => s.name === name) ?? expect.fail(name);
const bone = (skeleton: Skeleton, name: string) =>
  skeleton.bones.find((b) => b.name === name) ?? expect.fail(name);

describe("Skeleton", () => {
  it("places child bones through their parents", () => {
    const skeleton = new Skeleton(skeletonData(), pages, []);
    skeleton.pose("animation", 0);
    const hand = bone(skeleton, "hand");
    // The arm points up (rotation 90°), so the hand 5 along it sits above the arm.
    near([hand.worldX, hand.worldY], [10, 5]);
    near([hand.a, hand.b, hand.c, hand.d], [0, -1, 1, 0]);
  });

  it("animates rotation, stepped translation and scale", () => {
    const skeleton = new Skeleton(skeletonData(), pages, []);
    skeleton.pose("animation", 0.4);
    expect(bone(skeleton, "arm").rotation).toBeCloseTo(90 + 36);
    near([bone(skeleton, "arm").x, bone(skeleton, "arm").y], [10, 0]);
    skeleton.pose("animation", 0.5);
    near([bone(skeleton, "arm").x, bone(skeleton, "arm").y], [12, 3]);
    skeleton.pose("animation", 1);
    expect(bone(skeleton, "hand").scaleX).toBeCloseTo(3);
    expect(skeleton.duration("animation")).toBe(1);
  });

  it("switches and fades slots", () => {
    const skeleton = new Skeleton(skeletonData(), pages, []);
    skeleton.pose("animation", 0.5);
    expect(slot(skeleton, "glove").attachmentName).toBe("glove");
    near(slot(skeleton, "glove").color, [0.5, 0.5, 0.5, 0.5]);
    skeleton.pose("animation", 0.8);
    expect(slot(skeleton, "glove").attachmentName).toBeNull();
    expect(skeleton.attachmentOf(slot(skeleton, "glove"))).toBeNull();
  });

  it("wears chosen skins over the default one and ignores unknown skins", () => {
    const plain = new Skeleton(skeletonData(), pages, ["Gloves/Unknown"]);
    const gold = new Skeleton(skeletonData(), pages, ["Gloves/Gold"]);
    plain.pose("animation", 0);
    gold.pose("animation", 0);
    expect(plain.attachmentOf(slot(plain, "glove"))?.page).toBe(1);
    expect(gold.attachmentOf(slot(gold, "glove"))).toMatchObject({ page: 0, color: [1, 0, 0, 1] });
  });

  it("changes skins after it was made", () => {
    const skeleton = new Skeleton(skeletonData(), pages, []);
    skeleton.pose("animation", 0);
    expect(skeleton.attachmentOf(slot(skeleton, "glove"))?.page).toBe(1);
    skeleton.wear(["Gloves/Gold"]);
    expect(skeleton.attachmentOf(slot(skeleton, "glove"))?.page).toBe(0);
    skeleton.wear([]);
    expect(skeleton.attachmentOf(slot(skeleton, "glove"))?.page).toBe(1);
  });

  it("builds a region quad around the attachment's center, in bone space", () => {
    const skeleton = new Skeleton(skeletonData(), pages, []);
    skeleton.pose("animation", 0);
    const body = slot(skeleton, "body");
    const quad = skeleton.attachmentOf(body) ?? expect.fail("body");
    expect(Array.from(skeleton.worldVertices(body, quad))).toEqual([
      -10, -5, -10, 5, 10, 5, 10, -5,
    ]);
    near(quad.uvs, [0, 0.1, 0, 0, 0.2, 0, 0.2, 0.1]);
    near(quad.bounds, [0.005, 0.005, 0.195, 0.095]);
  });

  it("moves weighted mesh vertices with every bone that holds them", () => {
    const data = skeletonData();
    const defaults = data.skins[0]?.attachments ?? expect.fail("default skin");
    defaults.body = {
      body: {
        type: "mesh",
        name: "straight",
        uvs: [0, 0],
        triangles: [0, 0, 0],
        // One vertex held half by the root (at 0,0) and half by the hand (at its origin).
        vertices: [2, 0, 0, 0, 0.5, 2, 0, 0, 0.5],
      },
    };
    const skeleton = new Skeleton(data, pages, []);
    skeleton.pose("animation", 0);
    const body = slot(skeleton, "body");
    const mesh = skeleton.attachmentOf(body) ?? expect.fail("mesh");
    expect(mesh.weighted).toBe(true);
    near(Array.from(skeleton.worldVertices(body, mesh)), [5, 2.5]);
    near(mesh.bounds, [0.005, 0.005, 0.195, 0.095]);
  });

  it("refuses files that use features it cannot draw", () => {
    expect(() => new Skeleton(skeletonData({ ik: [{ name: "leg" }] }), pages, [])).toThrow(
      /ik constraints/,
    );
    const sheared = skeletonData();
    sheared.bones.push({ name: "odd", parent: "root", shearX: 5 });
    expect(() => new Skeleton(sheared, pages, [])).toThrow(/shear/);
    const deform = skeletonData();
    (deform.animations.animation as Record<string, unknown>).deform = {};
    expect(() => new Skeleton(deform, pages, [])).toThrow(/deform/);
  });
});
