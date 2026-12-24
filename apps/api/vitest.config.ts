import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { generatePrivateKey } from "viem/accounts";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          MIGRATIONS: await readD1Migrations("./migrations"),
          // A new key for every run.
          NAMES_SIGNER_KEY: generatePrivateKey(),
        },
      },
    })),
  ],
  test: { setupFiles: ["./test/setup.ts"] },
});
