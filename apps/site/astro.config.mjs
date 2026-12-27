import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://gaiaprotocol.com",
  // Pages keep the addresses that others link to, such as /privacy, without a slash at the end.
  build: { format: "file" },
  vite: { plugins: [tailwindcss()] },
});
