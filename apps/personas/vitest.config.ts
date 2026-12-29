import { randomBytes } from "node:crypto";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [
          cloudflareTest({
            wrangler: { configPath: "./wrangler.jsonc" },
            // Without this, the AI of our Cloudflare account would be asked. Tests bring their own.
            remoteBindings: false,
            // A new key for every run.
            miniflare: { bindings: { POST_KEY: randomBytes(32).toString("base64") } },
          }),
        ],
        test: { name: "server", include: ["test/worker/**/*.test.ts"] },
      },
      { test: { name: "app", include: ["test/app/**/*.test.ts"] } },
    ],
  },
});
