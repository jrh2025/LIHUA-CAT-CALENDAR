import { defineConfig } from "vitest/config";

// Vitest 單元測試設定
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
