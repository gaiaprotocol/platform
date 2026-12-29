import react from "@astrojs/react";
import { appkitViem, contentSecurityPolicy } from "@gaiaprotocol/wallet/astro";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import { personas } from "./scripts/integration.ts";

export default defineConfig({
  site: "https://personas.gaia.cc",
  devToolbar: { enabled: false },
  integrations: [react(), personas],
  vite: { plugins: [tailwindcss(), appkitViem] },
  security: { csp: contentSecurityPolicy() },
});
