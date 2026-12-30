/** Writes the metadata of every sparrow and deed to dist/metadata, ready to deploy. */
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import {
  DEED_PICTURE,
  DEEDS_PATH,
  deedMetadata,
  sparrowMetadata,
  SPARROWS_PATH,
} from "../src/metadata.ts";
import { sparrows } from "../src/sparrows.ts";

const DIST = new URL("../dist/metadata", import.meta.url);
const file = (path: string) => `${DIST.pathname}${path}`;

// The names of these files are only numbers, so nothing but this says that they are JSON.
const HEADERS = `/metadata/*
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=3600
  Content-Type: application/json; charset=utf-8
  X-Content-Type-Options: nosniff

/images/*
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=86400
  X-Content-Type-Options: nosniff
`;

rmSync(DIST, { recursive: true, force: true });
for (const folder of [SPARROWS_PATH, DEEDS_PATH, "/images"])
  mkdirSync(file(folder), { recursive: true });

sparrows.forEach((sparrow, id) => {
  writeFileSync(file(`${SPARROWS_PATH}/${id}`), JSON.stringify(sparrowMetadata(id, sparrow)));
  writeFileSync(file(`${DEEDS_PATH}/${id}`), JSON.stringify(deedMetadata(id)));
});
copyFileSync(new URL("../art/house-deed.jpg", import.meta.url), file(DEED_PICTURE));
writeFileSync(file("/_headers"), HEADERS);
writeFileSync(file("/_redirects"), "/ https://sigor.com 302\n");
console.log(`${sparrows.length} sparrows and ${sparrows.length} deeds`);
