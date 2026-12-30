import sharp from "sharp";
import { expect, test } from "vitest";
import { mix, paint, SIZE } from "../src/painter.ts";
import { sparrows, traits } from "../src/sparrows.ts";

const grounds = traits[0]!.parts.map((part) => part.value);

test.each(grounds)("on %s, a picture shows the colors of its layers", async (ground) => {
  const sparrow = sparrows.find((sparrow) => sparrow.Background === ground)!;
  const [png, pixels] = await Promise.all([paint(sparrow), mix(sparrow)]);
  const { width, height, format, hasAlpha } = await sharp(png).metadata();
  expect({ width, height, format, hasAlpha }).toEqual({
    width: SIZE,
    height: SIZE,
    format: "png",
    hasAlpha: false,
  });

  const shown = await sharp(png).ensureAlpha().raw().toBuffer();
  let off = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if ([0, 1, 2].some((c) => Math.abs(shown[i + c]! - pixels[i + c]!) > 8)) off++;
  }
  expect(off / (SIZE * SIZE)).toBeLessThan(0.002);
});
