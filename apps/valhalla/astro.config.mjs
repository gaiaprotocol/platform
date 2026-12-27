import react from "@astrojs/react";
import { appkitViem, contentSecurityPolicy } from "@gaiaprotocol/wallet/astro";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import { serviceWorker } from "./scripts/service-worker.ts";

export default defineConfig({
  site: "https://valhalla.gaia.cc",
  integrations: [react(), serviceWorker],
  vite: { plugins: [tailwindcss(), appkitViem] },
  security: { csp: contentSecurityPolicy() },
});
