import { randomBytes } from "node:crypto";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [
          cloudflareTest(async () => ({
            wrangler: { configPath: "./wrangler.jsonc" },
            // Without this, the AI of our Cloudflare account would be asked. Tests bring their own.
            remoteBindings: false,
            miniflare: {
              bindings: {
                // A new key for every run.
                POST_KEY: randomBytes(32).toString("base64"),
                MIGRATIONS: await readD1Migrations("../api/migrations"),
              },
              // For the API, which test/worker/whole.test.ts runs together with the server.
              d1Databases: ["DB"],
            },
          })),
        ],
        test: { name: "server", include: ["test/worker/**/*.test.ts"] },
      },
      { test: { name: "app", include: ["test/app/**/*.test.ts"] } },
    ],
  },
});
