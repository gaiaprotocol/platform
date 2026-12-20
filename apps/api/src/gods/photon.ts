import { PhotonImage, resize, SamplingFilter, watermark } from "@cf-wasm/photon/workerd";
import { type ImageMaker, THUMBNAIL_QUALITY, THUMBNAIL_SIZE } from "./images.ts";

/**
 * Composites with photon (Rust compiled to WebAssembly). Its alpha blending
 * matches the images the collection was minted with to within one or two levels
 * per channel. Needs far more than the Workers Free plan's 10 ms of CPU.
 */
export const photonImages: ImageMaker = {
  async compose(layers) {
    const [first, ...rest] = layers;
    if (!first) throw new Error("A god needs at least one layer");
    const image = PhotonImage.new_from_byteslice(first);
    try {
      for (const bytes of rest) {
        const layer = PhotonImage.new_from_byteslice(bytes);
        try {
          if (
            layer.get_width() !== image.get_width() ||
            layer.get_height() !== image.get_height()
          ) {
            throw new Error("Layers differ in size");
          }
          watermark(image, layer, 0n, 0n);
        } finally {
          layer.free();
        }
      }
      const small = resize(image, THUMBNAIL_SIZE, THUMBNAIL_SIZE, SamplingFilter.Lanczos3);
      try {
        return { png: image.get_bytes(), thumbnail: small.get_bytes_jpeg(THUMBNAIL_QUALITY) };
      } finally {
        small.free();
      }
    } finally {
      image.free();
    }
  },
};
