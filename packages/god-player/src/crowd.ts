import { FACES, type Kind } from "./faces.ts";
import { type MaskPaint, type Place, paintMask, placeOf } from "./mask.ts";
import { Renderer, type View } from "./renderer.ts";
import { Skeleton, type SkeletonData } from "./skeleton.ts";
import type { AtlasPage } from "./atlas.ts";

/** What a character is made of, once it has loaded. */
interface Loaded {
  data: SkeletonData;
  pages: AtlasPage[];
  images: ImageBitmap[];
}

export interface CrowdOptions {
  /**
   * Loads a character. It is asked once for each kind, when the first of them comes near the
   * screen, and again when that failed. Without this everyone stays a still picture, for people who
   * have to save data.
   */
  load?: ((kind: Kind) => Promise<Loaded>) | undefined;
  mask: MaskPaint;
  /** The color of the page, as red, green and blue. Pictures fade into it where they end. */
  ground: readonly [number, number, number];
}

export interface Sitter {
  kind: Kind;
  skins: string[];
  /** What to show in a canvas of this size, in CSS pixels. */
  view: (width: number, height: number) => View;
  /** Whether it comes with the mask on. */
  masked?: boolean;
  /**
   * The address of a still picture of the same god, such as its thumbnail. It shows until the
   * character has loaded, and stays when that does not work.
   */
  still?: string;
  /** Runs once there is something to see. */
  drawn?: () => void;
}

/** The pictures of the gods end here, in every direction. */
const EDGE = 512;
/** How far from the edge they begin to fade, when there is something to see behind it. */
const FADE = 210;
/** Larger drawing buffers than this take more time than they are worth. */
const WIDEST = 2_400;
/** Canvases narrower than this have too few pixels for a face, so they get more than the screen has. */
const SMALL = 60;
/** From here on a texel covers so many pixels that lines show steps. */
const COARSE = 1.25;
const FRAME = 1_000 / 60;
/** Faces narrower than this wait a moment for their files, so that larger ones get theirs first. */
const FIRST = 150;
const LATER = 1_200;
/** Canvases that are further away than this from the screen give their memory back. */
const AROUND = "900px";
/** A bone that has not moved, for still pictures. */
const AT_REST: Place = { a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 };
/** About how long the mask takes to come on or off, in milliseconds. */
const MASK_TIME = 130;

let canDraw: boolean | undefined;
/** Whether this browser has WebGL at all. Some have it turned off, or run where there is none. */
const hasWebGL = () => {
  if (canDraw === undefined) {
    const context = document.createElement("canvas").getContext("webgl");
    canDraw = Boolean(context);
    context?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return canDraw;
};

/** Where all characters of one kind are drawn, before each is copied to its own canvas. */
interface Stage {
  canvas: HTMLCanvasElement;
  renderer: Renderer;
  /** Texels per skeleton unit. */
  detail: number;
}

/**
 * Many gods on one page, all of them alive. Browsers let a page have about sixteen WebGL canvases,
 * so this has one for each kind of god that is on the page, which makes six at most, and copies
 * what it draws there into the canvases that people see.
 */
export class Crowd {
  private readonly faces = new Map<Element, Face>();
  private readonly loading = new Map<Kind, Promise<Loaded>>();
  private readonly stages = new Map<Kind, Stage>();
  private readonly isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
  private frame = 0;
  private last = 0;
  private turn = false;

  private readonly watch = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        const face = this.faces.get(target);
        if (face) face.isSeen = isIntersecting;
      }
      this.go();
    },
    { rootMargin: "60px" },
  );
  private readonly around = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries)
        this.faces.get(target)?.come(isIntersecting);
    },
    { rootMargin: AROUND },
  );
  private readonly sizes = new ResizeObserver((entries) => {
    for (const { target } of entries) this.faces.get(target)?.fit();
  });

  constructor(readonly options: CrowdOptions) {
    document.addEventListener("visibilitychange", () => this.go());
  }

  /** Shows a god in a canvas, which gets its size from CSS. */
  show(canvas: HTMLCanvasElement, sitter: Sitter): Face {
    const face = new Face(this, canvas, sitter);
    this.faces.set(canvas, face);
    this.around.observe(canvas);
    this.watch.observe(canvas);
    this.sizes.observe(canvas);
    return face;
  }

  /** Lets go of a canvas, unless another god is in it by now. */
  leave(canvas: HTMLCanvasElement, face: Face) {
    if (this.faces.get(canvas) !== face) return;
    this.around.unobserve(canvas);
    this.watch.unobserve(canvas);
    this.sizes.unobserve(canvas);
    this.faces.delete(canvas);
  }

  character(kind: Kind): Promise<Loaded> | undefined {
    // Without WebGL nothing could draw it, and there is the still picture.
    if (!hasWebGL()) return;
    let loading = this.loading.get(kind);
    if (!loading && this.options.load) {
      loading = this.options.load(kind);
      this.loading.set(kind, loading);
      // It may work the next time.
      loading.catch(() => this.loading.delete(kind));
    }
    return loading;
  }

  /**
   * Draws a character, and hands over the canvas with it in the top left corner. None when the
   * browser has no room for that at the moment.
   */
  draw(
    kind: Kind,
    character: Loaded,
    skeleton: Skeleton,
    view: View,
    size: { width: number; height: number },
  ): HTMLCanvasElement | undefined {
    let stage = this.stages.get(kind);
    if (!stage) {
      const canvas = document.createElement("canvas");
      let renderer;
      try {
        renderer = new Renderer(canvas);
        renderer.setPages(character.images);
      } catch {
        return;
      }
      const made: Stage = { canvas, renderer, detail: character.pages[0]?.scale ?? 1 };
      // Browsers take these away when a page was in the background for long. The next one is new.
      canvas.addEventListener("webglcontextlost", () => {
        if (this.stages.get(kind) === made) this.stages.delete(kind);
      });
      this.stages.set(kind, (stage = made));
    }
    const { canvas, renderer, detail } = stage;
    if (canvas.width < size.width) canvas.width = size.width;
    if (canvas.height < size.height) canvas.height = size.height;
    renderer.draw(skeleton, view, { size, fine: size.width / view.width / detail > COARSE });
    return canvas;
  }

  /** Keeps drawing for as long as there is anything to see. */
  go() {
    if (this.frame || document.hidden || ![...this.faces.values()].some((face) => face.isAwake))
      return;
    this.frame = requestAnimationFrame((now) => this.tick(now));
  }

  private tick(now: number) {
    this.frame = 0;
    const past = now - this.last;
    // Some screens ask for 120 pictures a second.
    if (past >= FRAME - 2) {
      this.last = now;
      this.turn = !this.turn;
      for (const face of this.faces.values())
        // Nobody sees whether a small face moves 60 times a second or 30.
        if (face.isAwake && (this.turn || face.isLarge || face.isChanging))
          face.advance(now, Math.min(past, 100));
    }
    this.go();
  }

  /** Whether people asked their device to keep things still. Then only the mask moves. */
  get moves() {
    return !this.isStill;
  }
}

/** One god in one canvas. */
export class Face {
  isSeen = false;
  private isNear = false;
  private hasAsked = false;
  private hasDrawn = false;
  private character: Loaded | undefined;
  private still: HTMLImageElement | undefined;
  private skeleton: Skeleton | undefined;
  private rest: Place | undefined;
  private view: View | undefined;
  /** 0 while the mask is on, 1 while it is off. */
  private lifted: number;
  private goal: number;
  private isNew = true;
  private readonly began = performance.now() - Math.random() * 2_000;
  private touchedAt = Number.NEGATIVE_INFINITY;
  private readonly context: CanvasRenderingContext2D | null;

  constructor(
    private readonly crowd: Crowd,
    private readonly canvas: HTMLCanvasElement,
    private readonly sitter: Sitter,
  ) {
    this.lifted = this.goal = sitter.masked ? 0 : 1;
    this.context = canvas.getContext("2d");
  }

  /** Comes near the screen, or goes far away from it. */
  come(isNear: boolean) {
    this.isNear = isNear;
    if (isNear) {
      this.ask();
      return this.fit();
    }
    this.view = undefined;
    this.canvas.width = this.canvas.height = 0;
  }

  /** Gets the picture and the files, the first time that someone may see them. */
  private ask() {
    if (this.hasAsked) return;
    this.hasAsked = true;
    const { kind, still } = this.sitter;
    const picture = still === undefined ? undefined : this.look(still);
    const files = this.files(kind)?.then((character) => character && this.enter(character));
    Promise.any([picture, files].filter((one) => one !== undefined)).catch(() => {
      // When it comes near again, it may work.
      this.hasAsked = false;
    });
  }

  private files(kind: Kind): Promise<Loaded | undefined> | undefined {
    if (this.canvas.clientWidth >= FIRST || !this.crowd.options.load)
      return this.crowd.character(kind);
    return new Promise((done) => setTimeout(done, LATER)).then(() => this.crowd.character(kind));
  }

  private async look(address: string) {
    const image = new Image();
    image.src = address;
    await image.decode();
    if (this.character) return;
    this.still = image;
    this.fit();
  }

  /** The files are there. */
  private enter(character: Loaded) {
    this.character = character;
    this.skeleton = new Skeleton(character.data, character.pages, this.sitter.skins);
    this.skeleton.pose("animation", 0);
    this.rest = placeOf(this.head(this.skeleton));
    this.still = undefined;
    this.isNew = true;
    this.fit();
    this.crowd.go();
  }

  /** Puts the mask on, or takes it off. */
  wear(on: boolean) {
    this.goal = on ? 0 : 1;
    this.crowd.go();
  }

  /** Holds the mask in the hand: 0 has it on, 1 has it off. */
  lift(amount: number) {
    this.lifted = this.goal = Math.min(1, Math.max(0, amount));
    this.isNew = true;
    this.crowd.go();
  }

  /** The god notices that someone touched it. */
  touch() {
    if (this.crowd.moves) this.touchedAt = performance.now();
  }

  leave() {
    this.crowd.leave(this.canvas, this);
  }

  get isChanging() {
    return this.isNew || this.lifted !== this.goal;
  }
  get isAwake() {
    const moves = this.skeleton && this.crowd.moves;
    return Boolean(this.view && this.isSeen && (moves || this.isChanging));
  }
  get isLarge() {
    return this.canvas.width > 300;
  }

  /** Makes the drawing buffer as large as the canvas is on the screen. */
  fit() {
    const { clientWidth: across, clientHeight: down } = this.canvas;
    if (!across || !down || !this.isNear || !(this.skeleton || this.still)) return;
    const density = Math.min(devicePixelRatio, 2) * (across < SMALL ? 1.5 : 1);
    const scale = Math.min(density, WIDEST / across);
    const [width, height] = [Math.round(across * scale), Math.round(down * scale)];
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    this.view = this.sitter.view(across, down);
    // Without this it would be empty until the next picture.
    this.draw(performance.now());
  }

  advance(now: number, past: number) {
    const left = this.goal - this.lifted;
    this.lifted =
      Math.abs(left) < 0.002 ? this.goal : this.lifted + left * (1 - Math.exp(-past / MASK_TIME));
    this.draw(now);
  }

  private draw(now: number) {
    const { view, context, canvas, sitter, crowd } = this;
    if (!view || !context) return;
    const size = { width: canvas.width, height: canvas.height };
    const paint = this.brush(context, view, size, now);
    if (!paint) return;
    this.isNew = false;
    const picture = () => {
      paint();
      fadeEdges(context, view, size, crowd.options.ground);
    };
    context.clearRect(0, 0, size.width, size.height);
    picture();
    if (!this.hasDrawn) {
      this.hasDrawn = true;
      sitter.drawn?.();
    }
    if (this.lifted >= 1) return;
    const [rest, head] =
      this.rest && this.skeleton ? [this.rest, this.head(this.skeleton)] : [AT_REST, AT_REST];
    const on = { face: FACES[sitter.kind], rest, head, view, size, lifted: this.lifted };
    paintMask(context, on, crowd.options.mask, picture);
  }

  /** What draws the god without its mask: alive, or as the still picture. */
  private brush(
    context: CanvasRenderingContext2D,
    view: View,
    { width, height }: { width: number; height: number },
    now: number,
  ): (() => void) | undefined {
    const { character, skeleton, still, sitter, crowd } = this;
    if (character && skeleton) {
      this.pose(skeleton, now);
      const stage = crowd.draw(sitter.kind, character, skeleton, view, { width, height });
      return stage && (() => context.drawImage(stage, 0, 0, width, height, 0, 0, width, height));
    }
    if (!still) return;
    const scale = width / view.width;
    const [left, top] = [(-EDGE - view.x) * scale, (view.y + view.height - EDGE) * scale];
    return () => context.drawImage(still, left, top, 2 * EDGE * scale, 2 * EDGE * scale);
  }

  private pose(skeleton: Skeleton, now: number) {
    if (!this.crowd.moves) return skeleton.pose("animation", 0);
    const touched = (now - this.touchedAt) / 1_000;
    if (touched < skeleton.duration("touched")) return skeleton.pose("touched", touched);
    const duration = skeleton.duration("animation");
    skeleton.pose("animation", duration ? ((now - this.began) / 1_000) % duration : 0);
  }

  private head(skeleton: Skeleton): Place {
    const head = skeleton.bones.find(({ name }) => name === "head");
    if (!head) throw new Error("This character has no head");
    return head;
  }
}

/** Where a view goes past the end of the picture, the picture fades into the page. */
function fadeEdges(
  context: CanvasRenderingContext2D,
  view: View,
  { width, height }: { width: number; height: number },
  ground: readonly [number, number, number],
) {
  const scale = width / view.width;
  const color = (alpha: number) => `rgb(${ground.join(" ")} / ${alpha})`;
  const fade = (x0: number, y0: number, x1: number, y1: number) => {
    const gradient = context.createLinearGradient(x0, y0, x1, y1);
    gradient.addColorStop(0, color(0));
    gradient.addColorStop(0.55, color(0.62));
    gradient.addColorStop(0.97, color(1));
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
  };
  const right = (EDGE - view.x) * scale;
  const left = (-EDGE - view.x) * scale;
  const top = (view.y + view.height - EDGE) * scale;
  const bottom = (view.y + view.height + EDGE) * scale;
  const soft = FADE * scale;
  if (right < width) fade(right - soft, 0, right, 0);
  if (left > 0) fade(left + soft, 0, left, 0);
  if (top > 0) fade(0, top + soft, 0, top);
  if (bottom < height) fade(0, bottom - soft, 0, bottom);
}
