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
  /** Loads a character. It is asked once for each kind, and again when that failed. */
  load: (kind: Kind) => Promise<Loaded>;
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
/** About how long the mask takes to come on or off, in milliseconds. */
const MASK_TIME = 130;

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
  private readonly sizes = new ResizeObserver((entries) => {
    for (const { target } of entries) this.faces.get(target)?.fit();
  });

  constructor(readonly options: CrowdOptions) {
    document.addEventListener("visibilitychange", () => this.go());
  }

  /**
   * Shows a god in a canvas, which gets its size from CSS. The answer comes at once, and `drawn`
   * tells when there is something to see.
   */
  show(canvas: HTMLCanvasElement, sitter: Sitter): Face {
    const drawn = this.character(sitter.kind).then((character) => {
      if (this.faces.get(canvas) === face) face.enter(character);
    });
    const face = new Face(this, canvas, sitter, drawn);
    this.faces.set(canvas, face);
    this.watch.observe(canvas);
    this.sizes.observe(canvas);
    return face;
  }

  /** Lets go of a canvas, unless another god is in it by now. */
  leave(canvas: HTMLCanvasElement, face: Face) {
    if (this.faces.get(canvas) !== face) return;
    this.watch.unobserve(canvas);
    this.sizes.unobserve(canvas);
    this.faces.delete(canvas);
  }

  private character(kind: Kind): Promise<Loaded> {
    let loading = this.loading.get(kind);
    if (!loading) {
      loading = this.options.load(kind);
      this.loading.set(kind, loading);
      // It may work the next time.
      loading.catch(() => this.loading.delete(kind));
    }
    return loading;
  }

  /** Draws a character, and hands over the canvas with it in the top left corner. */
  draw(
    kind: Kind,
    character: Loaded,
    skeleton: Skeleton,
    view: View,
    size: { width: number; height: number },
  ): HTMLCanvasElement {
    let stage = this.stages.get(kind);
    if (!stage) {
      const canvas = document.createElement("canvas");
      const renderer = new Renderer(canvas);
      renderer.setPages(character.images);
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
  private character: Loaded | undefined;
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
    /** Settles once the god is there. It fails when its files do not load or cannot be drawn. */
    readonly drawn: Promise<void>,
  ) {
    this.lifted = this.goal = sitter.masked ? 0 : 1;
    this.context = canvas.getContext("2d");
  }

  /** The files are there. */
  enter(character: Loaded) {
    this.character = character;
    this.skeleton = new Skeleton(character.data, character.pages, this.sitter.skins);
    this.skeleton.pose("animation", 0);
    this.rest = placeOf(this.head(this.skeleton));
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
    return Boolean(this.skeleton && this.isSeen && (this.crowd.moves || this.isChanging));
  }
  get isLarge() {
    return this.canvas.width > 300;
  }

  /** Makes the drawing buffer as large as the canvas is on the screen. */
  fit() {
    const { clientWidth: across, clientHeight: down } = this.canvas;
    if (!across || !down || !this.skeleton) return;
    const density = Math.min(devicePixelRatio, 2) * (across < SMALL ? 1.5 : 1);
    const scale = Math.min(density, WIDEST / across);
    const [width, height] = [Math.round(across * scale), Math.round(down * scale)];
    if (this.view && this.canvas.width === width && this.canvas.height === height) return;
    this.canvas.width = width;
    this.canvas.height = height;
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
    const { character, skeleton, rest, view, context, canvas, sitter, crowd } = this;
    if (!character || !skeleton || !rest || !view || !context) return;
    this.isNew = false;
    this.pose(skeleton, now);
    const { width, height } = canvas;
    const size = { width, height };
    const stage = crowd.draw(sitter.kind, character, skeleton, view, size);
    const picture = () => {
      context.drawImage(stage, 0, 0, width, height, 0, 0, width, height);
      fadeEdges(context, view, size, crowd.options.ground);
    };
    context.clearRect(0, 0, width, height);
    picture();
    if (this.lifted >= 1) return;
    const head = this.head(skeleton);
    const face = FACES[sitter.kind];
    const on = { face, rest, head, view, size, lifted: this.lifted };
    paintMask(context, on, crowd.options.mask, picture);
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
