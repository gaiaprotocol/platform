import { type AtlasPage, parseAtlas } from "./atlas.ts";
import { Renderer } from "./renderer.ts";
import { Skeleton, type SkeletonData } from "./skeleton.ts";

export { type AtlasPage, type AtlasRegion, parseAtlas, textureCoord } from "./atlas.ts";
export { Renderer } from "./renderer.ts";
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
  /** Upper bound for the drawing buffer's side in pixels. */
  maxResolution?: number;
}

/**
 * Plays a character in a canvas. Pauses while the canvas is off screen or the tab
 * is hidden, and shows a still pose to people who prefer reduced motion.
 */
export class GodPlayer {
  private readonly skeleton: Skeleton;
  private readonly renderer: Renderer;
  private readonly idle: string;
  private readonly touchAnimation: string | undefined;
  private readonly maxResolution: number;
  private readonly still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  private readonly cleanups: (() => void)[] = [];
  private animation: string;
  private startedAt = 0;
  private frame = 0;
  private visible = true;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    character: Character,
    skins: string[],
    options: PlayerOptions = {},
  ) {
    this.skeleton = new Skeleton(character.data, character.pages, skins);
    this.idle = options.idle ?? "animation";
    this.animation = this.idle;
    const touch = options.touch ?? "touched";
    this.touchAnimation = this.skeleton.animationNames.includes(touch) ? touch : undefined;
    this.maxResolution = options.maxResolution ?? 1024;
    this.renderer = new Renderer(canvas);
    this.renderer.setPages(character.images);

    const resize = new ResizeObserver(() => this.resize());
    resize.observe(canvas);
    const intersection = new IntersectionObserver(([entry]) => {
      this.visible = entry?.isIntersecting ?? true;
      this.schedule();
    });
    intersection.observe(canvas);
    const onVisibility = () => this.schedule();
    document.addEventListener("visibilitychange", onVisibility);
    this.cleanups.push(
      () => resize.disconnect(),
      () => intersection.disconnect(),
      () => document.removeEventListener("visibilitychange", onVisibility),
    );
    this.resize();
    this.startedAt = performance.now();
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

  private resize() {
    const side =
      Math.min(this.maxResolution, Math.round(this.canvas.clientWidth * devicePixelRatio)) || 1;
    if (this.canvas.width !== side) {
      this.canvas.width = side;
      this.canvas.height = side;
      this.draw(performance.now());
    }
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
    this.renderer.draw(this.skeleton);
  }
}
