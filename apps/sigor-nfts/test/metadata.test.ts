import { expect, test } from "vitest";
import { deedMetadata, sparrowMetadata } from "../src/metadata.ts";
import { sparrows } from "../src/sparrows.ts";

test("metadata of a sparrow", () => {
  expect(sparrowMetadata(3546, sparrows[3546]!)).toEqual({
    name: "SPARROW #3546",
    description: "시고르 참새 8,001마리 가운데 3546번입니다. No. 3546 of the 8,001 Sigor Sparrows.",
    image: "https://app-server.gaia.cc/images/sigor-sparrows/3546.png",
    external_url: "https://sigor.com",
    attributes: [
      { trait_type: "Background", value: "Sky blue" },
      { trait_type: "Tail", value: "Turkey" },
      { trait_type: "Body", value: "Brown" },
      { trait_type: "Back", value: "Tomatos" },
      { trait_type: "Eye", value: "Seagull" },
      { trait_type: "Beak", value: "Pigeon" },
      { trait_type: "Shoes", value: "Eagle" },
      { trait_type: "Text Balloon", value: "Innermost feelings" },
      { trait_type: "Wings", value: "Hold item" },
      { trait_type: "Hold Item", value: "Corn" },
      { trait_type: "Hair Accessory", value: "Straw hat" },
    ],
  });
});

test("metadata of a deed", () => {
  expect(deedMetadata(0)).toEqual({
    name: "HOUSEDEED #0",
    description: "시고르 집문서 8,001장 가운데 0번입니다. No. 0 of the 8,001 Sigor House Deeds.",
    image: "https://app-server.gaia.cc/images/sigor-house-deed.jpg",
    external_url: "https://sigor.com",
  });
});
