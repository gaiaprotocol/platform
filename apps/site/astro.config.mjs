import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://gaiaprotocol.com",
  vite: { plugins: [tailwindcss()] },
});
