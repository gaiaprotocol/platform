import { type AtlasPage, parseAtlas } from "./atlas.ts";
import { type Filter, Renderer, type View } from "./renderer.ts";
import { Skeleton, type SkeletonData } from "./skeleton.ts";

export { type AtlasPage, type AtlasRegion, parseAtlas, textureCoord } from "./atlas.ts";
export { type Filter, Renderer, type View } from "./renderer.ts";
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
   * Side of the drawing buffer in pixels. The default draws one texel per pixel
   * (the view's width times the atlas scale); the browser then scales the canvas
   * smoothly to its size on the page.
   */
  resolution?: number;
  /**
   * "sharp" by default, as the animation files ask: smooth sampling leaves faint
   * seams where two meshes meet, such as across a face.
   */
  filter?: Filter;
}

/** The 1024 × 1024 square around the origin that the still images of the collection were made from. */
export const STILL_VIEW: View = { x: -512, y: -512, width: 1024, height: 1024 };

/**
 * Plays a character in a canvas. Pauses while the canvas is off screen or the tab
 * is hidden, and shows a still pose to people who prefer reduced motion.
 */
export class GodPlayer {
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
    this.skeleton = new Skeleton(character.data, character.pages, skins);
    this.idle = options.idle ?? "animation";
    this.animation = this.idle;
    const touch = options.touch ?? "touched";
    this.touchAnimation = this.skeleton.animationNames.includes(touch) ? touch : undefined;
    this.view = options.view ?? STILL_VIEW;
    const resolution = Math.round(
      options.resolution ?? this.view.width * (character.pages[0]?.scale ?? 1),
    );
    canvas.width = resolution;
    canvas.height = Math.round((resolution * this.view.height) / this.view.width);
    this.renderer = new Renderer(canvas);
    this.renderer.setPages(character.images, options.filter ?? "sharp");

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
