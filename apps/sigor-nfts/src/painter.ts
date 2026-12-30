import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { layersOf, type Sparrow } from "./sparrows.ts";

const ART = new URL("../art/", import.meta.url);
export const SIZE = 1000;
const RAW = { width: SIZE, height: SIZE, channels: 4 } as const;

/** 256 colors would turn these into stripes. */
const GRADIENTS = new Set(["Rainbow"]);

/** Each layer is read once: a thousand sparrows share a background. */
const layers = new Map<string, Promise<Buffer>>();

/** The colors of a sparrow's picture, four bytes a pixel. */
export async function mix(sparrow: Sparrow): Promise<Buffer> {
  const [ground, ...rest] = await Promise.all(layersOf(sparrow).map(read));
  return sharp(ground, { raw: RAW })
    .composite(rest.map((input) => ({ input, raw: RAW })))
    .raw()
    .toBuffer();
}

/**
 * A sparrow as a PNG. 256 colors make it half the size, and on a plain background
 * nobody can tell.
 */
export async function paint(sparrow: Sparrow): Promise<Buffer> {
  const picture = sharp(await mix(sparrow), { raw: RAW }).removeAlpha();
  return GRADIENTS.has(sparrow.Background ?? "")
    ? picture.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer()
    : picture.png({ palette: true, colours: 256, dither: 0, effort: 7 }).toBuffer();
}

function read(layer: string): Promise<Buffer> {
  let pixels = layers.get(layer);
  if (!pixels) {
    pixels = sharp(fileURLToPath(new URL(encodeURI(layer), ART)))
      .ensureAlpha()
      .raw()
      .toBuffer();
    layers.set(layer, pixels);
  }
  return pixels;
}
