import { PhotonImage } from "@cf-wasm/photon/workerd";
import { describe, expect, it } from "vitest";
import { THUMBNAIL_SIZE } from "../src/gods/images.ts";
import { photonImages } from "../src/gods/photon.ts";

/** A PNG of one color, as photon encodes it. */
function solid(size: number, [r, g, b, a]: [number, number, number, number]) {
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < pixels.length; i += 4) pixels.set([r, g, b, a], i);
  const image = new PhotonImage(pixels, size, size);
  try {
    return image.get_bytes();
  } finally {
    image.free();
  }
}

const pixelAt = (png: Uint8Array, x: number, y: number) => {
  const image = PhotonImage.new_from_byteslice(png);
  try {
    const i = (y * image.get_width() + x) * 4;
    return Array.from(image.get_raw_pixels().slice(i, i + 4));
  } finally {
    image.free();
  }
};

describe("the photon compositor", () => {
  it("blends each layer over the ones below, like the minted images", async () => {
    const { png, thumbnail } = await photonImages.compose([
      solid(16, [200, 0, 0, 255]),
      solid(16, [0, 0, 200, 128]),
      solid(16, [0, 255, 0, 0]),
    ]);
    const [r = 0, g = 0, b = 0, a = 0] = pixelAt(png, 3, 3);
    // Blending rounds down, so an opaque base can come out at 254 (the minted images do the same).
    expect(a).toBeGreaterThanOrEqual(254);
    expect(g).toBe(0);
    expect(Math.abs(r - 100)).toBeLessThanOrEqual(1);
    expect(Math.abs(b - 100)).toBeLessThanOrEqual(1);

    const small = PhotonImage.new_from_byteslice(thumbnail);
    expect([small.get_width(), small.get_height()]).toEqual([THUMBNAIL_SIZE, THUMBNAIL_SIZE]);
    small.free();
    expect(Array.from(thumbnail.slice(0, 2))).toEqual([0xff, 0xd8]);
  });

  it("refuses layers of different sizes", async () => {
    await expect(
      photonImages.compose([solid(16, [0, 0, 0, 255]), solid(8, [0, 0, 0, 255])]),
    ).rejects.toThrow("Layers differ in size");
  });
});
