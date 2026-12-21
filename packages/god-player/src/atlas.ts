export interface AtlasPage {
  name: string;
  index: number;
  width: number;
  height: number;
  /** Texels per skeleton unit. Images packed at half size say 0.5. */
  scale: number;
  regions: Map<string, AtlasRegion>;
}

/** A packed image. Sizes are in page pixels; `ox`, `oy`, `ow`, `oh` describe whitespace trimmed at export. */
export interface AtlasRegion {
  name: string;
  page: AtlasPage;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Packed turned by 90°. */
  rotate: boolean;
  ox: number;
  oy: number;
  ow: number;
  oh: number;
}

/** Reads the text atlas format: pages, each followed by its regions. */
export function parseAtlas(text: string): AtlasPage[] {
  const pages: AtlasPage[] = [];
  let page: AtlasPage | undefined;
  let region: AtlasRegion | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      page = undefined;
      region = undefined;
      continue;
    }
    const colon = line.indexOf(":");
    if (colon < 0) {
      if (!page) {
        page = {
          name: line,
          index: pages.length,
          width: 0,
          height: 0,
          scale: 1,
          regions: new Map(),
        };
        pages.push(page);
      } else {
        region = {
          name: line,
          page,
          x: 0,
          y: 0,
          w: 0,
          h: 0,
          rotate: false,
          ox: 0,
          oy: 0,
          ow: 0,
          oh: 0,
        };
        page.regions.set(line, region);
      }
      continue;
    }
    const key = line.slice(0, colon).trim();
    const values = line
      .slice(colon + 1)
      .split(",")
      .map((v) => v.trim());
    const numbers = values.map(Number);
    if (region) {
      if (key === "bounds")
        [region.x, region.y, region.w, region.h] = numbers as [number, number, number, number];
      else if (key === "offsets")
        [region.ox, region.oy, region.ow, region.oh] = numbers as [number, number, number, number];
      else if (key === "rotate") {
        if (!["true", "false", "90", "0"].includes(values[0] ?? ""))
          throw new Error(`Unsupported rotation: ${values[0]}`);
        region.rotate = values[0] === "true" || values[0] === "90";
      }
    } else if (page && key === "size") {
      [page.width, page.height] = numbers as [number, number];
    } else if (page && key === "scale") {
      page.scale = numbers[0] ?? 1;
    }
  }
  for (const p of pages) {
    for (const r of p.regions.values()) {
      if (!r.ow) {
        r.ow = r.w;
        r.oh = r.h;
      }
    }
  }
  return pages;
}

/**
 * The region's packed rectangle in texture coordinates, half a texel inside its
 * edges: smooth sampling clamped to it never blends in the padding around the
 * region, which would draw a faint seam where two pieces of a picture meet.
 */
export function regionBounds(region: AtlasRegion): [number, number, number, number] {
  const width = region.rotate ? region.h : region.w;
  const height = region.rotate ? region.w : region.h;
  const { width: pageWidth, height: pageHeight } = region.page;
  return [
    (region.x + 0.5) / pageWidth,
    (region.y + 0.5) / pageHeight,
    (region.x + Math.max(width - 0.5, 0.5)) / pageWidth,
    (region.y + Math.max(height - 0.5, 0.5)) / pageHeight,
  ];
}

/**
 * Texture coordinate on the page for a point of the original, untrimmed image
 * (s to the right and t downwards, both 0 to 1).
 */
export function textureCoord(region: AtlasRegion, s: number, t: number): [number, number] {
  const ps = (s * region.ow - region.ox) / region.w;
  const pt = (t * region.oh - (region.oh - region.h - region.oy)) / region.h;
  const x = region.rotate ? region.x + pt * region.h : region.x + ps * region.w;
  const y = region.rotate ? region.y + (1 - ps) * region.w : region.y + pt * region.h;
  return [x / region.page.width, y / region.page.height];
}
