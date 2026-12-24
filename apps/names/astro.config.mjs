import react from "@astrojs/react";
import { appkitViem, contentSecurityPolicy } from "@gaiaprotocol/wallet/astro";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://names.gaia.cc",
  integrations: [react()],
  vite: { plugins: [tailwindcss(), appkitViem] },
  security: { csp: contentSecurityPolicy() },
});
