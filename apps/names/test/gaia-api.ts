import type { NameRecord } from "../src/lib/names.ts";

const held = (name: string): NameRecord => ({
  name,
  available: false,
  reason: "taken",
  freeAt: null,
  ens: name === "athena",
  holder: {
    address: "0x1111222233334444555566667777888899990000",
    since: "2025-01-21T04:50:00.000Z",
    godMode: true,
    godCount: 1,
    gods: [{ id: 1, thumbnail: "https://god-images.gaia.cc/1/test.jpg" }],
  },
});

const nobodys = (name: string, reason: NameRecord["reason"]): NameRecord => ({
  name,
  available: reason === null,
  reason,
  freeAt: reason === "resting" || reason === "claiming" ? "2027-01-23T00:00:00.000Z" : null,
  ens: reason === "on-ens" || reason === "claiming",
  holder: null,
});

/** Stands in for gaia-api in the tests: it knows a few names, and stumbles over one. */
export default {
  fetch(request: Request): Response {
    const typed = decodeURIComponent(new URL(request.url).pathname.replace(/^\/names\//, ""));
    const name = typed.toLowerCase();
    if (name === "stumble") return Response.json({ error: "Something broke" }, { status: 500 });
    if (/[\s<%]/.test(name) && name !== "</script>")
      return Response.json({ error: "This name has a character" }, { status: 400 });
    if (["athena", "아테나", "</script>"].includes(name)) return Response.json(held(name));
    if (name === "gaia") return Response.json(nobodys(name, "reserved"));
    if (name === "selene") return Response.json(nobodys(name, "resting"));
    if (name === "luna") return Response.json(nobodys(name, "on-ens"));
    if (name === "ares") return Response.json(nobodys(name, "claiming"));
    return Response.json(nobodys(name, null));
  },
};
