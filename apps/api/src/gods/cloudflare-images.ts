import { type ImageMaker, THUMBNAIL_QUALITY, THUMBNAIL_SIZE } from "./images.ts";

const streamOf = (bytes: Uint8Array) => new Response(bytes).body as ReadableStream<Uint8Array>;

const bytesOf = async (result: ImageTransformationResult) =>
  new Uint8Array(await result.response().arrayBuffer());

/**
 * Composites in Cloudflare Images, through the Worker's Images binding. The
 * work runs in Cloudflare's image service rather than in the Worker, whose CPU
 * the Workers Free plan holds to 10 ms a request.
 *
 * Every layer is 1024×1024, so each one is drawn at the top left corner, over
 * the ones before it. A saved look costs two transformations: the image and
 * its thumbnail.
 */
export function cloudflareImages(images: ImagesBinding): ImageMaker {
  return {
    async compose(layers) {
      const [first, ...rest] = layers;
      if (!first) throw new Error("A god needs at least one layer");
      const stack = rest.reduce(
        (below, layer) => below.draw(images.input(streamOf(layer)), { top: 0, left: 0 }),
        images.input(streamOf(first)),
      );
      // No quality for PNG: with one, the service may answer a palette PNG.
      const png = await bytesOf(await stack.output({ format: "image/png" }));
      const thumbnail = await bytesOf(
        await images
          .input(streamOf(png))
          .transform({ width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE })
          .output({ format: "image/jpeg", quality: THUMBNAIL_QUALITY }),
      );
      return { png, thumbnail };
    },
  };
}
