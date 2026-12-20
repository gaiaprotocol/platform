import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://gods.gaia.cc",
  integrations: [react()],
  vite: { plugins: [tailwindcss()] },
  /*
   * Scripts and styles are allowed by hash, so nothing injected into a page can
   * run. Wallets talk to many hosts (RPCs, Base Account), so connections and
   * frames stay open to any https address. Framing is set in public/_headers.
   */
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        "connect-src 'self' https: wss:",
        "img-src 'self' data: blob: https://god-images.gaia.cc",
        "font-src 'self'",
        "frame-src https:",
        "worker-src 'self' blob:",
        "base-uri 'self'",
        "form-action 'self'",
      ],
      // Cloudflare adds its Web Analytics beacon to every page of the zone.
      scriptDirective: {
        resources: ["'self'", "'wasm-unsafe-eval'", "https://static.cloudflareinsights.com"],
      },
    },
  },
});
