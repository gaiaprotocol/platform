import type { God } from "@gaiaprotocol/personas";
import stone from "../assets/god-0.webp";
import fire from "../assets/god-47.webp";
import water from "../assets/god-48.webp";

/**
 * Three gods of our own that greet people on the first page. They are here as they looked when we
 * made it, so that they are there before the API answers, and also when it does not.
 */
export const STAGE_GODS: [God, ...God[]] = [
  {
    id: 0,
    type: "Stone",
    gender: "Man",
    parts: {
      Background: "Background",
      "Background Accessory": "Constellation",
      Body: "Cloak",
      Face: "Barbarian",
      Hair: "Natural",
      "Front Accessory": "Laurel Wreath",
      Hand: "None",
    },
    image: stone.src,
  },
  {
    id: 47,
    type: "Fire",
    gender: "Woman",
    parts: {
      Background: "Background",
      Body: "Peplos",
      Face: "Glance",
      Hair: "Braid",
      Head: "Eye Tattoo",
      Wing: "None",
      Accessory: "None",
    },
    image: fire.src,
  },
  {
    id: 48,
    type: "Water",
    gender: "Woman",
    parts: {
      Background: "BlueMarble5",
      Eye: "Blue Serious",
      Body: "Light",
      Hair: "White Lady",
      Mouth: "Blue Scoff",
      Outer: "Black Cloak",
      Onepiece: "White Himation",
      Accessory: "None",
      "Back Hair": "White Long Wavy",
    },
    image: water.src,
  },
];
