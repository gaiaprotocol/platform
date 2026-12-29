import { type AtlasPage, parseAtlas } from "./atlas.ts";
import { type Filter, Renderer, type View } from "./renderer.ts";
import { Skeleton, type SkeletonData } from "./skeleton.ts";

export {
  type AtlasPage,
  type AtlasRegion,
  parseAtlas,
  regionBounds,
  textureCoord,
} from "./atlas.ts";
export { Crowd, type CrowdOptions, type Face, type Sitter } from "./crowd.ts";
export { FACES, type FacePlaces, type Kind, kindOf, PORTRAIT, viewOfEyes } from "./faces.ts";
export type { MaskPaint } from "./mask.ts";
export { type DrawOptions, type Filter, Renderer, type View } from "./renderer.ts";
export { bezier, sample, Skeleton, type SkeletonData } from "./skeleton.ts";

/** Where the files of one character are: skeleton JSON, atlas text and the atlas pages in order. */
export interface CharacterFiles {
  skeleton: string;
  atlas: string;
  pages: string[];
}

export interface Character {
  data: SkeletonData;
  pages: AtlasPage[];
  images: ImageBitmap[];
}

const ok = (response: Response) => {
  if (!response.ok) throw new Error(`${response.url} answered ${response.status}`);
  return response;
};

export async function loadCharacter(
  files: CharacterFiles,
  signal?: AbortSignal,
): Promise<Character> {
  const [data, atlas] = await Promise.all([
    fetch(files.skeleton, { signal: signal ?? null })
      .then(ok)
      .then((r) => r.json() as Promise<SkeletonData>),
    fetch(files.atlas, { signal: signal ?? null })
      .then(ok)
      .then((r) => r.text()),
  ]);
  const pages = parseAtlas(atlas);
  if (pages.length !== files.pages.length) {
    throw new Error(
      `The atlas has ${pages.length} pages but ${files.pages.length} images were given`,
    );
  }
  const images = await Promise.all(
    files.pages.map(async (url) => {
      const blob = await fetch(url, { signal: signal ?? null })
        .then(ok)
        .then((r) => r.blob());
      return createImageBitmap(blob, { premultiplyAlpha: "premultiply" });
    }),
  );
  return { data, pages, images };
}

export interface PlayerOptions {
  /** Looping animation. */
  idle?: string;
  /** Played once when the character is clicked or tapped, then back to idle. */
  touch?: string;
  /** What part of the world to show. The default is the square the collection's still images show. */
  view?: View;
  /**
   * Width of the drawing buffer in pixels. By default the player draws at the
   * size the canvas takes on the screen, in device pixels (at most
   * MAX_RESOLUTION), and draws again at the new size whenever that changes.
   * The canvas must get its size from CSS.
   */
  resolution?: number;
  /** "smooth" by default. */
  filter?: Filter;
}

/** The 1024 × 1024 square around the origin that the still images of the collection were made from. */
export const STILL_VIEW: View = { x: -512, y: -512, width: 1024, height: 1024 };

/** Widest drawing buffer the player picks by itself, in pixels. */
export const MAX_RESOLUTION = 2048;

/**
 * The drawing buffer for a canvas `width` device pixels wide that shows `view`:
 * as wide as the canvas up to MAX_RESOLUTION, with the view's shape. Null for a
 * canvas under one pixel wide, as it is while it is not laid out.
 */
export function bufferSize(width: number, view: View): { width: number; height: number } | null {
  if (!(width >= 1)) return null;
  const w = Math.min(MAX_RESOLUTION, Math.round(width));
  return { width: w, height: Math.max(1, Math.round((w * view.height) / view.width)) };
}

/**
 * Plays a character in a canvas. Pauses while the canvas is off screen or the tab
 * is hidden, and shows a still pose to people who prefer reduced motion.
 */
export class GodPlayer {
  private readonly canvas: HTMLCanvasElement;
  private readonly skeleton: Skeleton;
  private readonly renderer: Renderer;
  private readonly idle: string;
  private readonly touchAnimation: string | undefined;
  private readonly view: View;
  private readonly still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  private readonly cleanups: (() => void)[] = [];
  private animation: string;
  private startedAt = 0;
  private frame = 0;
  private visible = true;

  constructor(
    canvas: HTMLCanvasElement,
    character: Character,
    skins: string[],
    options: PlayerOptions = {},
  ) {
    this.canvas = canvas;
    this.skeleton = new Skeleton(character.data, character.pages, skins);
    this.idle = options.idle ?? "animation";
    this.animation = this.idle;
    const touch = options.touch ?? "touched";
    this.touchAnimation = this.skeleton.animationNames.includes(touch) ? touch : undefined;
    this.view = options.view ?? STILL_VIEW;
    this.renderer = new Renderer(canvas);
    this.renderer.setPages(character.images, options.filter ?? "smooth");

    if (options.resolution) {
      this.resize(options.resolution);
    } else {
      // Until the canvas is laid out, one texel per pixel.
      const onScreen = canvas.getBoundingClientRect().width * devicePixelRatio;
      this.resize(onScreen || this.view.width * (character.pages[0]?.scale ?? 1));
      const sizes = new ResizeObserver(([entry]) => {
        if (!entry) return;
        const box = entry.devicePixelContentBoxSize?.[0];
        if (this.resize(box ? box.inlineSize : entry.contentRect.width * devicePixelRatio))
          this.draw(performance.now());
      });
      try {
        sizes.observe(canvas, { box: "device-pixel-content-box" });
      } catch {
        sizes.observe(canvas); // Safari has no device-pixel-content-box.
      }
      this.cleanups.push(() => sizes.disconnect());
    }

    const intersection = new IntersectionObserver(([entry]) => {
      this.visible = entry?.isIntersecting ?? true;
      this.schedule();
    });
    intersection.observe(canvas);
    const onVisibility = () => this.schedule();
    document.addEventListener("visibilitychange", onVisibility);
    this.cleanups.push(
      () => intersection.disconnect(),
      () => document.removeEventListener("visibilitychange", onVisibility),
    );
    this.startedAt = performance.now();
    this.draw(performance.now());
  }

  /** Dresses the character in other skins, for example while a holder tries parts on. */
  wear(skins: string[]) {
    this.skeleton.wear(skins);
    this.draw(performance.now());
  }

  /** Plays the touch animation once, if the character has one. */
  touch() {
    if (!this.touchAnimation || this.still) return;
    this.animation = this.touchAnimation;
    this.startedAt = performance.now();
    this.schedule();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    for (const cleanup of this.cleanups) cleanup();
    this.renderer.dispose();
  }

  /**
   * Sizes the drawing buffer for a canvas `width` device pixels wide (see
   * bufferSize). Returns whether the size changed; changing it clears the canvas.
   */
  private resize(width: number): boolean {
    const size = bufferSize(width, this.view);
    if (!size || (this.canvas.width === size.width && this.canvas.height === size.height))
      return false;
    this.canvas.width = size.width;
    this.canvas.height = size.height;
    return true;
  }

  private schedule() {
    cancelAnimationFrame(this.frame);
    if (!this.still && this.visible && !document.hidden)
      this.frame = requestAnimationFrame((now) => this.tick(now));
  }

  private tick(now: number) {
    this.draw(now);
    this.schedule();
  }

  private draw(now: number) {
    let time = this.still ? 0 : (now - this.startedAt) / 1000;
    if (this.animation !== this.idle && time >= this.skeleton.duration(this.animation)) {
      this.animation = this.idle;
      this.startedAt = now;
      time = 0;
    }
    const duration = this.skeleton.duration(this.animation);
    this.skeleton.pose(this.animation, duration > 0 ? time % duration : 0);
    this.renderer.draw(this.skeleton, this.view);
  }
}
