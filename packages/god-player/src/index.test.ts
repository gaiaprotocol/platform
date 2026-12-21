import { describe, expect, it } from "vitest";
import { bufferSize, MAX_RESOLUTION, STILL_VIEW } from "./index.ts";

describe("bufferSize", () => {
  it("draws one pixel per device pixel the canvas takes on screen", () => {
    // A 450 CSS px player on a screen with two device pixels per CSS pixel.
    expect(bufferSize(900, STILL_VIEW)).toEqual({ width: 900, height: 900 });
    expect(bufferSize(612.4, STILL_VIEW)).toEqual({ width: 612, height: 612 });
  });

  it("keeps the view's shape", () => {
    expect(bufferSize(800, { x: 0, y: 0, width: 400, height: 300 })).toEqual({
      width: 800,
      height: 600,
    });
  });

  it("stops at MAX_RESOLUTION", () => {
    expect(bufferSize(5000, STILL_VIEW)).toEqual({ width: MAX_RESOLUTION, height: MAX_RESOLUTION });
  });

  it("waits while the canvas has no size", () => {
    expect(bufferSize(0, STILL_VIEW)).toBeNull();
    expect(bufferSize(0.4, STILL_VIEW)).toBeNull();
    expect(bufferSize(Number.NaN, STILL_VIEW)).toBeNull();
  });
});
