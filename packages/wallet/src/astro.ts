import { fileURLToPath } from "node:url";

/**
 * AppKit, the dialog WalletConnect opens, loads viem with `import("viem")`. A dynamic
 * import of the whole package keeps every viem export alive, and the sign-in button on
 * every page then loads all of viem up front. AppKit uses three of its functions, so
 * this Vite plugin points that import at a module that exports only those.
 */
export const appkitViem = {
  name: "gaia:appkit-viem",
  enforce: "pre" as const,
  resolveId(source: string, importer: string | undefined) {
    if (
      source === "viem" &&
      importer?.includes("/@reown/appkit-controllers/") &&
      importer.endsWith("/ViemUtil.js")
    ) {
      return fileURLToPath(new URL("./viem-for-appkit.ts", import.meta.url));
    }
    return undefined;
  },
};

/**
 * The Content Security Policy of an app that signs people in, for Astro's
 * `security.csp`. Scripts are allowed by hash, so nothing injected into a page can
 * run. Inline styles are allowed too: WalletConnect's dialog (AppKit) sets them as it
 * draws. It brings its own fonts, and so does Base Account. Wallets talk to many hosts
 * (RPCs, Base Account, WalletConnect), so connections and frames stay open to any https
 * address. Framing is set in public/_headers.
 */
export const contentSecurityPolicy = () => {
  const local = [process.env.PUBLIC_GAIA_API, process.env.PUBLIC_ETHEREUM_RPC_URL]
    .filter((url) => url !== undefined)
    // Sockets go to the same places.
    .map((url) => ` ${url} ${url.replace(/^http/, "ws")}`)
    .join("");
  return {
    directives: [
      "default-src 'self'" as const,
      `connect-src 'self' https: wss:${local}` as const,
      "img-src 'self' data: blob: https://god-images.gaia.cc" as const,
      "font-src 'self' data: https://fonts.reown.com" as const,
      "frame-src https:" as const,
      "worker-src 'self' blob:" as const,
      "base-uri 'self'" as const,
      "form-action 'self'" as const,
    ],
    styleDirective: { resources: ["'self'", "'unsafe-inline'"] },
    // Cloudflare adds its Web Analytics beacon to every page of the zone.
    scriptDirective: {
      resources: ["'self'", "'wasm-unsafe-eval'", "https://static.cloudflareinsights.com"],
    },
  };
};
