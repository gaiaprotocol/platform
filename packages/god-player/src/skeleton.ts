import { type AtlasPage, type AtlasRegion, regionBounds, textureCoord } from "./atlas.ts";

/* The parts of the exported JSON this player reads. */

export interface SkeletonData {
  skeleton: { x: number; y: number; width: number; height: number };
  bones: BoneData[];
  slots: SlotData[];
  skins: { name: string; attachments?: Record<string, Record<string, AttachmentData>> }[];
  animations: Record<string, AnimationData>;
  [other: string]: unknown;
}

interface BoneData {
  name: string;
  parent?: string;
  x?: number;
  y?: number;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  shearX?: number;
  shearY?: number;
  inherit?: string;
  transform?: string;
}

interface SlotData {
  name: string;
  bone: string;
  color?: string;
  attachment?: string;
  blend?: string;
  dark?: string;
}

interface AttachmentData {
  type?: string;
  name?: string;
  path?: string;
  color?: string;
  x?: number;
  y?: number;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  width?: number;
  height?: number;
  uvs?: number[];
  triangles?: number[];
  vertices?: number[];
  skin?: string;
  parent?: string;
}

interface KeyData {
  time?: number;
  value?: number;
  x?: number;
  y?: number;
  curve?: "stepped" | number[];
  name?: string | null;
  color?: string;
}

interface AnimationData {
  bones?: Record<string, Record<string, KeyData[]>>;
  slots?: Record<string, Record<string, KeyData[]>>;
  [other: string]: unknown;
}

/* What the player works with. */

export type Color = [number, number, number, number];

export interface Bone {
  readonly name: string;
  readonly parent: Bone | undefined;
  readonly setup: { x: number; y: number; rotation: number; scaleX: number; scaleY: number };
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  /** World transform: [a b; c d] plus translation. */
  a: number;
  b: number;
  c: number;
  d: number;
  worldX: number;
  worldY: number;
}

export interface Slot {
  readonly name: string;
  readonly bone: Bone;
  readonly setupColor: Color;
  readonly setupAttachment: string | null;
  color: Color;
  attachmentName: string | null;
}

/** An attachment ready to draw: vertices in bone space and texture coordinates on its page. */
export interface Attachment {
  page: number;
  color: Color;
  /** Pairs of x, y; or, when weighted, for each vertex: bone count, then bone index, x, y, weight per bone. */
  vertices: number[];
  weighted: boolean;
  uvs: number[];
  triangles: number[];
  /** Where the attachment's region lies on its page; see `regionBounds`. */
  bounds: [number, number, number, number];
}

interface Key {
  time: number;
  values: number[];
  curve: "stepped" | number[] | undefined;
}

interface Animation {
  duration: number;
  timelines: ((time: number) => void)[];
}

const DEG = Math.PI / 180;
const WHITE: Color = [1, 1, 1, 1];

function parseColor(hex: string | undefined): Color {
  if (!hex) return WHITE;
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) throw new Error(`Invalid color: ${hex}`);
  const channel = (i: number) => (i < hex.length ? parseInt(hex.slice(i, i + 2), 16) / 255 : 1);
  return [channel(0), channel(2), channel(4), channel(6)];
}

const cubic = (p0: number, p1: number, p2: number, p3: number, s: number) => {
  const u = 1 - s;
  return u * u * u * p0 + 3 * u * u * s * p1 + 3 * u * s * s * p2 + s * s * s * p3;
};

/**
 * Value of a bezier curve between two keys at time x. Control points are given
 * in absolute time and value, as the editor exports them.
 */
export function bezier(
  x0: number,
  y0: number,
  cx1: number,
  cy1: number,
  cx2: number,
  cy2: number,
  x3: number,
  y3: number,
  x: number,
): number {
  let lo = 0;
  let hi = 1;
  for (let n = 0; n < 24; n++) {
    const mid = (lo + hi) / 2;
    if (cubic(x0, cx1, cx2, x3, mid) < x) lo = mid;
    else hi = mid;
  }
  return cubic(y0, cy1, cy2, y3, (lo + hi) / 2);
}

/** Interpolated values of sorted keys at a time. */
export function sample(keys: Key[], time: number): number[] {
  const first = keys[0];
  if (!first) throw new Error("A timeline needs at least one key");
  if (time <= first.time) return first.values;
  let i = keys.length - 1;
  while ((keys[i]?.time ?? 0) > time) i--;
  const key = keys[i] as Key;
  const next = keys[i + 1];
  if (!next || key.curve === "stepped") return key.values;
  const curve = key.curve;
  return key.values.map((value, c) => {
    const target = next.values[c] ?? value;
    if (!curve) return value + ((target - value) * (time - key.time)) / (next.time - key.time);
    const [cx1 = 0, cy1 = 0, cx2 = 0, cy2 = 0] = curve.slice(c * 4, c * 4 + 4);
    return bezier(key.time, value, cx1, cy1, cx2, cy2, next.time, target, time);
  });
}

function updateWorldTransform(bone: Bone) {
  const r = bone.rotation * DEG;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const la = cos * bone.scaleX;
  const lb = -sin * bone.scaleY;
  const lc = sin * bone.scaleX;
  const ld = cos * bone.scaleY;
  const p = bone.parent;
  if (!p) {
    bone.a = la;
    bone.b = lb;
    bone.c = lc;
    bone.d = ld;
    bone.worldX = bone.x;
    bone.worldY = bone.y;
    return;
  }
  bone.a = p.a * la + p.b * lc;
  bone.b = p.a * lb + p.b * ld;
  bone.c = p.c * la + p.d * lc;
  bone.d = p.c * lb + p.d * ld;
  bone.worldX = p.a * bone.x + p.b * bone.y + p.worldX;
  bone.worldY = p.c * bone.x + p.d * bone.y + p.worldY;
}

function unsupported(what: string): never {
  throw new Error(`This animation file uses ${what}, which the god player does not support`);
}

/** Rejects files that use features this player would draw wrongly. */
function checkSupported(data: SkeletonData) {
  for (const constraint of ["ik", "transform", "path", "physics"]) {
    const list = data[constraint];
    if (Array.isArray(list) && list.length) unsupported(`${constraint} constraints`);
  }
  for (const bone of data.bones) {
    if ((bone.inherit ?? bone.transform ?? "normal") !== "normal")
      unsupported("bone inheritance other than normal");
    if (bone.shearX || bone.shearY) unsupported("bone shear");
  }
  for (const slot of data.slots) {
    if ((slot.blend ?? "normal") !== "normal") unsupported(`${slot.blend} blending`);
    if (slot.dark) unsupported("two-color tinting");
  }
}

export class Skeleton {
  readonly bones: Bone[];
  readonly slots: Slot[];
  private readonly animations: Map<string, Animation>;
  private readonly cache = new Map<string, Attachment | null>();
  private wearing: string[];
  private readonly skins: Map<string, Record<string, Record<string, AttachmentData>>>;
  private readonly regions = new Map<string, AtlasRegion>();

  /** @param skinNames Skins to wear, later ones on top, for example ["Body/Chiton", "Hair/Pontiff"]. Unknown names are ignored. */
  constructor(data: SkeletonData, pages: AtlasPage[], skinNames: string[]) {
    checkSupported(data);
    const byName = new Map<string, Bone>();
    this.bones = data.bones.map((raw) => {
      const setup = {
        x: raw.x ?? 0,
        y: raw.y ?? 0,
        rotation: raw.rotation ?? 0,
        scaleX: raw.scaleX ?? 1,
        scaleY: raw.scaleY ?? 1,
      };
      const parent = raw.parent === undefined ? undefined : byName.get(raw.parent);
      if (raw.parent !== undefined && !parent)
        throw new Error(`Bone ${raw.name} comes before its parent`);
      const bone: Bone = {
        name: raw.name,
        parent,
        setup,
        ...setup,
        a: 1,
        b: 0,
        c: 0,
        d: 1,
        worldX: 0,
        worldY: 0,
      };
      byName.set(raw.name, bone);
      return bone;
    });
    this.slots = data.slots.map((raw) => {
      const bone = byName.get(raw.bone);
      if (!bone) throw new Error(`Slot ${raw.name} names an unknown bone`);
      const setupColor = parseColor(raw.color);
      const setupAttachment = raw.attachment ?? null;
      return {
        name: raw.name,
        bone,
        setupColor,
        setupAttachment,
        color: setupColor,
        attachmentName: setupAttachment,
      };
    });
    for (const page of pages)
      for (const [name, region] of page.regions) this.regions.set(name, region);
    this.skins = new Map(data.skins.map((skin) => [skin.name, skin.attachments ?? {}]));
    this.wearing = skinNames.filter((name) => this.skins.has(name));
    const slotsByName = new Map(this.slots.map((slot) => [slot.name, slot]));
    this.animations = new Map(
      Object.entries(data.animations).map(([name, raw]) => [
        name,
        parseAnimation(raw, byName, slotsByName),
      ]),
    );
  }

  /** Changes the skins worn, later ones on top. Unknown names are ignored. */
  wear(skinNames: string[]) {
    this.wearing = skinNames.filter((name) => this.skins.has(name));
  }

  get animationNames(): string[] {
    return [...this.animations.keys()];
  }

  duration(animation: string): number {
    return this.animation(animation).duration;
  }

  /** Puts every bone and slot at the given moment (seconds) of an animation. */
  pose(animation: string, time: number) {
    for (const bone of this.bones) Object.assign(bone, bone.setup);
    for (const slot of this.slots) {
      slot.color = slot.setupColor;
      slot.attachmentName = slot.setupAttachment;
    }
    for (const apply of this.animation(animation).timelines) apply(time);
    for (const bone of this.bones) updateWorldTransform(bone);
  }

  /** The attachment a slot shows now, or null when it shows nothing. */
  attachmentOf(slot: Slot): Attachment | null {
    const key = slot.attachmentName;
    if (key === null) return null;
    for (const skin of [...this.wearing].reverse().concat("default")) {
      const raw = this.skins.get(skin)?.[slot.name]?.[key];
      if (!raw) continue;
      const id = `${skin}\n${slot.name}\n${key}`;
      if (!this.cache.has(id)) this.cache.set(id, this.prepare(raw, key, slot.name));
      return this.cache.get(id) ?? null;
    }
    return null;
  }

  /** World positions of an attachment's vertices, as x, y pairs. */
  worldVertices(
    slot: Slot,
    attachment: Attachment,
    out: Float32Array | number[] = [],
  ): Float32Array | number[] {
    const v = attachment.vertices;
    const count = attachment.uvs.length / 2;
    if (!attachment.weighted) {
      const { a, b, c, d, worldX, worldY } = slot.bone;
      for (let i = 0; i < count; i++) {
        const x = v[i * 2] as number;
        const y = v[i * 2 + 1] as number;
        out[i * 2] = a * x + b * y + worldX;
        out[i * 2 + 1] = c * x + d * y + worldY;
      }
      return out;
    }
    let p = 0;
    for (let i = 0; i < count; i++) {
      const influences = v[p++] as number;
      let wx = 0;
      let wy = 0;
      for (let k = 0; k < influences; k++, p += 4) {
        const bone = this.bones[v[p] as number];
        if (!bone) throw new Error("A mesh is weighted to a bone that does not exist");
        const x = v[p + 1] as number;
        const y = v[p + 2] as number;
        const weight = v[p + 3] as number;
        wx += (bone.a * x + bone.b * y + bone.worldX) * weight;
        wy += (bone.c * x + bone.d * y + bone.worldY) * weight;
      }
      out[i * 2] = wx;
      out[i * 2 + 1] = wy;
    }
    return out;
  }

  private animation(name: string): Animation {
    const found = this.animations.get(name);
    if (!found) throw new Error(`No animation named ${name}`);
    return found;
  }

  private prepare(raw: AttachmentData, key: string, slotName: string): Attachment | null {
    const type = raw.type ?? "region";
    if (type === "boundingbox" || type === "point") return null;
    const region = this.regions.get(raw.path ?? raw.name ?? key);
    const color = parseColor(raw.color);
    if (type === "region") {
      if (!region) return null;
      return {
        page: region.page.index,
        color,
        ...regionGeometry(raw, region),
        weighted: false,
        bounds: regionBounds(region),
      };
    }
    if (type !== "mesh" && type !== "linkedmesh") unsupported(`${type} attachments`);
    const mesh =
      type === "linkedmesh"
        ? this.skins.get(raw.skin ?? "default")?.[slotName]?.[raw.parent ?? ""]
        : raw;
    if (!mesh || !region || !mesh.uvs || !mesh.triangles || !mesh.vertices) return null;
    const uvs: number[] = [];
    for (let i = 0; i < mesh.uvs.length; i += 2) {
      uvs.push(...textureCoord(region, mesh.uvs[i] as number, mesh.uvs[i + 1] as number));
    }
    return {
      page: region.page.index,
      color,
      vertices: mesh.vertices,
      weighted: mesh.vertices.length > mesh.uvs.length,
      uvs,
      triangles: mesh.triangles,
      bounds: regionBounds(region),
    };
  }
}

/** A region attachment as a quad in bone space, with its texture coordinates. */
function regionGeometry(raw: AttachmentData, region: AtlasRegion) {
  const w = raw.width ?? region.ow;
  const h = raw.height ?? region.oh;
  const sx = raw.scaleX ?? 1;
  const sy = raw.scaleY ?? 1;
  const left = (-w / 2 + (region.ox * w) / region.ow) * sx;
  const right = (-w / 2 + ((region.ox + region.w) * w) / region.ow) * sx;
  const bottom = (-h / 2 + (region.oy * h) / region.oh) * sy;
  const top = (-h / 2 + ((region.oy + region.h) * h) / region.oh) * sy;
  const r = (raw.rotation ?? 0) * DEG;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const x = raw.x ?? 0;
  const y = raw.y ?? 0;
  const corners: [number, number][] = [
    [left, bottom],
    [left, top],
    [right, top],
    [right, bottom],
  ];
  // The same corners in the original image, s to the right and t downwards.
  const s0 = region.ox / region.ow;
  const s1 = (region.ox + region.w) / region.ow;
  const t0 = (region.oh - region.oy - region.h) / region.oh;
  const t1 = (region.oh - region.oy) / region.oh;
  const imageCorners: [number, number][] = [
    [s0, t1],
    [s0, t0],
    [s1, t0],
    [s1, t1],
  ];
  return {
    vertices: corners.flatMap(([px, py]) => [x + px * cos - py * sin, y + px * sin + py * cos]),
    uvs: imageCorners.flatMap(([s, t]) => textureCoord(region, s, t)),
    triangles: [0, 1, 2, 2, 3, 0],
  };
}

function parseAnimation(
  raw: AnimationData,
  bones: Map<string, Bone>,
  slots: Map<string, Slot>,
): Animation {
  for (const kind of [
    "deform",
    "drawOrder",
    "events",
    "ik",
    "transform",
    "path",
    "physics",
    "attachments",
  ]) {
    if (raw[kind]) unsupported(`${kind} timelines`);
  }
  let duration = 0;
  const keys = (frames: KeyData[], read: (frame: KeyData) => number[]): Key[] =>
    frames.map((frame) => {
      const time = frame.time ?? 0;
      duration = Math.max(duration, time);
      return { time, values: read(frame), curve: frame.curve };
    });
  const timelines: ((time: number) => void)[] = [];

  for (const [boneName, byType] of Object.entries(raw.bones ?? {})) {
    const bone = bones.get(boneName);
    if (!bone) throw new Error(`An animation moves an unknown bone: ${boneName}`);
    for (const [type, frames] of Object.entries(byType)) {
      if (type === "rotate") {
        const k = keys(frames, (f) => [f.value ?? 0]);
        timelines.push((t) => {
          bone.rotation = bone.setup.rotation + (sample(k, t)[0] ?? 0);
        });
      } else if (type === "translate") {
        const k = keys(frames, (f) => [f.x ?? 0, f.y ?? 0]);
        timelines.push((t) => {
          const [x = 0, y = 0] = sample(k, t);
          bone.x = bone.setup.x + x;
          bone.y = bone.setup.y + y;
        });
      } else if (type === "scale") {
        const k = keys(frames, (f) => [f.x ?? 1, f.y ?? 1]);
        timelines.push((t) => {
          const [x = 1, y = 1] = sample(k, t);
          bone.scaleX = bone.setup.scaleX * x;
          bone.scaleY = bone.setup.scaleY * y;
        });
      } else {
        unsupported(`${type} bone timelines`);
      }
    }
  }

  for (const [slotName, byType] of Object.entries(raw.slots ?? {})) {
    const slot = slots.get(slotName);
    if (!slot) throw new Error(`An animation changes an unknown slot: ${slotName}`);
    for (const [type, frames] of Object.entries(byType)) {
      if (type === "attachment") {
        const k = frames.map((f) => ({ time: f.time ?? 0, name: f.name ?? null }));
        for (const f of k) duration = Math.max(duration, f.time);
        timelines.push((t) => {
          let i = k.length - 1;
          while (i > 0 && (k[i]?.time ?? 0) > t) i--;
          const key = k[i];
          if (key && key.time <= t) slot.attachmentName = key.name;
        });
      } else if (type === "rgba") {
        const k = keys(frames, (f) => parseColor(f.color));
        timelines.push((t) => {
          slot.color = sample(k, t) as Color;
        });
      } else {
        unsupported(`${type} slot timelines`);
      }
    }
  }
  return { duration, timelines };
}
