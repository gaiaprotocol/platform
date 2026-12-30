import { SUPPLY, traits, type Sparrow } from "./sparrows.ts";

/** Where the metadata and the pictures live. */
export const HOME = "https://nft.sigor.com";
export const SPARROWS_PATH = "/metadata/sparrows";
export const DEEDS_PATH = "/metadata/house-deeds";
export const PICTURES_PATH = "/images/sparrows";
export const DEED_PICTURE = "/images/house-deed.jpg";

/** What the contracts ask app-server.gaia.cc for, with the token's number at the end. */
export const CONTRACT_SPARROWS_PATH = "/metadata/standard/shigor-sparrows";
export const CONTRACT_DEEDS_PATH = "/metadata/standard/shigor-house-deeds";

const SITE = "https://sigor.com";
const TOTAL = SUPPLY.toLocaleString("en");

export function sparrowMetadata(id: number, sparrow: Sparrow) {
  return {
    name: `SPARROW #${id}`,
    description: `시고르 참새 ${TOTAL}마리 가운데 ${id}번입니다. No. ${id} of the ${TOTAL} Sigor Sparrows.`,
    image: `${HOME}${PICTURES_PATH}/${id}.png`,
    external_url: SITE,
    attributes: traits.flatMap(({ name }) => {
      const value = sparrow[name];
      return value === undefined ? [] : [{ trait_type: name, value }];
    }),
  };
}

export function deedMetadata(id: number) {
  return {
    name: `HOUSEDEED #${id}`,
    description: `시고르 집문서 ${TOTAL}장 가운데 ${id}번입니다. No. ${id} of the ${TOTAL} Sigor House Deeds.`,
    image: `${HOME}${DEED_PICTURE}`,
    external_url: SITE,
  };
}
