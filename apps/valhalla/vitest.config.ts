import { generateKeyPairSync, randomBytes } from "node:crypto";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const keys = () => ({
  // New ones for every run.
  MESSAGE_KEY: randomBytes(32).toString("base64"),
  PUSH_KEY: JSON.stringify(
    generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" }),
  ),
});

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [
          cloudflareTest({
            wrangler: { configPath: "./wrangler.jsonc" },
            // Without this, the AI of our Cloudflare account would be asked. Tests bring their own.
            remoteBindings: false,
            miniflare: { bindings: keys() },
          }),
        ],
        test: { name: "server", include: ["test/worker/**/*.test.ts"] },
      },
      { test: { name: "app", include: ["test/app/**/*.test.ts"] } },
    ],
  },
});
