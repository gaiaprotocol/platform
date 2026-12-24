/** Turns part layers into a god's image. Tests replace it. */
export interface ImageMaker {
  /**
   * Stacks PNG layers of the same size, bottom one first. Answers the full image
   * as PNG and a small JPEG for galleries.
   */
  compose(layers: Uint8Array[]): Promise<{ png: Uint8Array; thumbnail: Uint8Array }>;
}

export const THUMBNAIL_SIZE = 400;
export const THUMBNAIL_QUALITY = 80;

/** Object key of the thumbnail that belongs to an image. */
export const thumbnailKey = (imageKey: string) => imageKey.replace(/\.png$/, ".jpg");

/** Where the god-images bucket is served. */
export const IMAGES = "https://god-images.gaia.cc";

export const thumbnailUrl = (imageKey: string) => `${IMAGES}/${thumbnailKey(imageKey)}`;
