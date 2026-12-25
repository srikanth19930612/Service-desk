import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Integration tests: run against the development database (docker compose up first).
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.int.test.ts"],
    environment: "node",
    setupFiles: ["dotenv/config", "./vitest.int.setup.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
