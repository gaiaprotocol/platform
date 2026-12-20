import { describe, expect, it } from "vitest";
import { cloudflareImages } from "../src/gods/cloudflare-images.ts";

const read = (stream: ReadableStream<Uint8Array>) => new Response(stream).text();
const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/** Writes down what is asked of it instead of drawing: an "image" is the list of steps that made it. */
class StepTransformer implements ImageTransformer {
  constructor(readonly steps: Promise<string[]>) {}

  transform(transform: ImageTransform): StepTransformer {
    return new StepTransformer(
      this.steps.then((steps) => [...steps, `resize ${transform.width}x${transform.height}`]),
    );
  }

  draw(
    image: ReadableStream<Uint8Array> | ImageTransformer,
    options?: ImageDrawOptions,
  ): StepTransformer {
    const drawn: Promise<string[]> =
      image instanceof StepTransformer
        ? image.steps
        : read(image as ReadableStream<Uint8Array>).then((text) => [text]);
    return new StepTransformer(
      Promise.all([this.steps, drawn]).then(([steps, over]) => [
        ...steps,
        `draw ${over.join(" ")} at ${JSON.stringify(options)}`,
      ]),
    );
  }

  async output(options: ImageOutputOptions) {
    const text = `${(await this.steps).join(", ")} as ${options.format}${options.quality ? ` ${options.quality}` : ""}`;
    const result: ImageTransformationResult = {
      response: () => new Response(text),
      contentType: () => options.format,
      image: () => new Response(text).body as ReadableStream<Uint8Array>,
    };
    return result;
  }
}

const binding = {
  input: (stream: ReadableStream<Uint8Array>) =>
    new StepTransformer(read(stream).then((text) => [text])),
} as unknown as ImagesBinding;

describe("the Cloudflare Images compositor", () => {
  it("draws each layer over the ones below at the top left, then makes the thumbnail from the image", async () => {
    const { png, thumbnail } = await cloudflareImages(binding).compose([
      encode("back"),
      encode("body"),
      encode("hair"),
    ]);
    const image =
      'back, draw body at {"top":0,"left":0}, draw hair at {"top":0,"left":0} as image/png';
    // No quality on the PNG: with one, the service may answer a palette PNG.
    expect(decode(png)).toBe(image);
    expect(decode(thumbnail)).toBe(`${image}, resize 400x400 as image/jpeg 80`);
  });

  it("needs at least one layer", async () => {
    await expect(cloudflareImages(binding).compose([])).rejects.toThrow(
      "A god needs at least one layer",
    );
  });
});
