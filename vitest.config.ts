import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./test/wrangler.test.jsonc" },
      miniflare: { bindings: { SETUP_CODE: "correct-horse-battery-staple" } },
    }),
  ],
  test: { include: ["test/**/*.test.ts"] },
});
