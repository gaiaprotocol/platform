import { Drama, Landmark, MessagesSquare, ScrollText, Swords } from "@lucide/astro";
import { links } from "./links.ts";

/** Product names and what each one does, in the order shown on the home page. */
export const apps = [
  {
    name: "The Gods",
    description: "3,333 membership NFTs on Ethereum. Holding one opens God Mode.",
    icon: Landmark,
    url: links.gods,
  },
  {
    name: "Gaia Names",
    description: "Claim a .gaia name and use it in every Gaia app.",
    icon: ScrollText,
    url: links.names,
  },
  {
    name: "Personas",
    description: "An onchain profile with posts and a chat room of your own, on Base.",
    icon: Drama,
    url: links.personas,
  },
  {
    name: "Valhalla",
    description: "The messenger that only Gods holders can enter.",
    icon: MessagesSquare,
    url: links.valhalla,
  },
  {
    name: "Gaia War",
    description: "A strategy game played entirely onchain.",
    icon: Swords,
    url: undefined,
  },
] as const;
