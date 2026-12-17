import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const alias = { "@": fileURLToPath(new URL("./src", import.meta.url)) };

export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: "unit", include: ["tests/unit/**/*.test.ts"], environment: "node" } },
      {
        resolve: { alias },
        test: {
          name: "integration", include: ["tests/integration/**/*.test.ts"], environment: "node",
          globalSetup: "tests/integration/global-setup.ts", fileParallelism: false, testTimeout: 30_000, hookTimeout: 120_000,
        },
      },
    ],
  },
});
