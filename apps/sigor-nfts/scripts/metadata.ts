/**
 * Writes the metadata of every sparrow and deed, ready to deploy: to dist/metadata for
 * nft.sigor.com, and once more to dist/contracts for the address that the contracts ask.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import {
  CONTRACT_DEEDS_PATH,
  CONTRACT_SPARROWS_PATH,
  DEED_PICTURE,
  DEEDS_PATH,
  deedMetadata,
  HOME,
  PICTURES_PATH,
  sparrowMetadata,
  SPARROWS_PATH,
} from "../src/metadata.ts";
import { sparrows } from "../src/sparrows.ts";

// The names of these files are only numbers, so nothing but this says that they are JSON.
const HEADERS = `/metadata/*
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=3600
  Content-Type: application/json; charset=utf-8
  X-Content-Type-Options: nosniff
`;

write("metadata", SPARROWS_PATH, DEEDS_PATH, "/ https://sigor.com 302\n");
// The pictures had this address for an hour on 2026-12-30, and someone may have kept it.
write(
  "contracts",
  CONTRACT_SPARROWS_PATH,
  CONTRACT_DEEDS_PATH,
  `/ https://sigor.com 302
/images/sigor-sparrows/* ${HOME}${PICTURES_PATH}/:splat 301
/images/sigor-house-deed.jpg ${HOME}${DEED_PICTURE} 301
`,
);
console.log(`${sparrows.length} sparrows and ${sparrows.length} deeds`);

function write(folder: string, sparrowsPath: string, deedsPath: string, redirects: string) {
  const dist = new URL(`../dist/${folder}`, import.meta.url).pathname;
  rmSync(dist, { recursive: true, force: true });
  for (const path of [sparrowsPath, deedsPath]) mkdirSync(`${dist}${path}`, { recursive: true });
  sparrows.forEach((sparrow, id) => {
    writeFileSync(`${dist}${sparrowsPath}/${id}`, JSON.stringify(sparrowMetadata(id, sparrow)));
    writeFileSync(`${dist}${deedsPath}/${id}`, JSON.stringify(deedMetadata(id)));
  });
  writeFileSync(`${dist}/_headers`, HEADERS);
  writeFileSync(`${dist}/_redirects`, redirects);
}
