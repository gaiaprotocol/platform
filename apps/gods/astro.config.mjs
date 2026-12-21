import { fileURLToPath } from "node:url";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

/**
 * AppKit, the dialog WalletConnect opens, loads viem with `import("viem")`. A dynamic
 * import of the whole package keeps every viem export alive, and the sign-in button on
 * every page then loads all of viem up front. AppKit uses three of its functions, so
 * that import is pointed at a module that exports only those.
 */
const appkitViem = {
  name: "gods:appkit-viem",
  enforce: "pre",
  resolveId(source, importer) {
    if (
      source === "viem" &&
      importer?.includes("/@reown/appkit-controllers/") &&
      importer.endsWith("/ViemUtil.js")
    ) {
      return fileURLToPath(new URL("./src/lib/viem-for-appkit.ts", import.meta.url));
    }
  },
};

export default defineConfig({
  site: "https://gods.gaia.cc",
  integrations: [react()],
  vite: { plugins: [tailwindcss(), appkitViem] },
  /*
   * Scripts are allowed by hash, so nothing injected into a page can run. Inline
   * styles are allowed too: WalletConnect's dialog (AppKit) sets them as it draws,
   * along with its own fonts. Wallets talk to many hosts (RPCs, Base Account,
   * WalletConnect), so connections and frames stay open to any https address.
   * Framing is set in public/_headers.
   */
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        "connect-src 'self' https: wss:",
        "img-src 'self' data: blob: https://god-images.gaia.cc",
        "font-src 'self' https://fonts.reown.com",
        "frame-src https:",
        "worker-src 'self' blob:",
        "base-uri 'self'",
        "form-action 'self'",
      ],
      styleDirective: { resources: ["'self'", "'unsafe-inline'"] },
      // Cloudflare adds its Web Analytics beacon to every page of the zone.
      scriptDirective: {
        resources: ["'self'", "'wasm-unsafe-eval'", "https://static.cloudflareinsights.com"],
      },
    },
  },
});
