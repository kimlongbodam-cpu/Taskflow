import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          JWT_ACCESS_SECRET: "test-access-secret-that-is-long-enough-123",
          JWT_REFRESH_SECRET: "test-refresh-secret-that-is-long-enough-456",
          FRONTEND_ORIGIN: "http://localhost:3000",
          TEST_MIGRATIONS: await readD1Migrations("./migrations"),
        },
      },
    })),
  ],
  test: {
    setupFiles: ["./test/apply-migrations.ts"],
  },
});
