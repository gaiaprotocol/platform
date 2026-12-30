/**
 * Paints every sparrow into dist/pictures, ready to deploy. Takes about two minutes and
 * 630 MB.
 *
 *   node scripts/pictures.ts
 */
import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import sharp from "sharp";
import { DEED_PICTURE, PICTURES_PATH } from "../src/metadata.ts";
import { paint } from "../src/painter.ts";
import { sparrows, SUPPLY } from "../src/sparrows.ts";

const DIST = new URL("../dist/pictures", import.meta.url).pathname;
const FOLDER = `${DIST}${PICTURES_PATH}`;
const HEADERS = `/images/*
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=86400
  X-Content-Type-Options: nosniff
`;

rmSync(DIST, { recursive: true, force: true });
mkdirSync(FOLDER, { recursive: true });
writeFileSync(`${DIST}/_headers`, HEADERS);
copyFileSync(new URL("../art/house-deed.jpg", import.meta.url), `${DIST}${DEED_PICTURE}`);

// Every picture on a thread of its own is faster than many threads on one picture.
sharp.concurrency(1);
let next = 0;
const painter = async () => {
  for (let id = next++; id < sparrows.length; id = next++) {
    await writeFile(`${FOLDER}/${id}.png`, await paint(sparrows[id]!));
    if (id % 1000 === 0) console.log(`Sparrow ${id}`);
  }
};
await Promise.all(Array.from({ length: availableParallelism() }, painter));

const painted = readdirSync(FOLDER).length;
if (painted !== SUPPLY) throw new Error(`Only ${painted} of ${SUPPLY} pictures`);
console.log(`${painted} pictures`);
