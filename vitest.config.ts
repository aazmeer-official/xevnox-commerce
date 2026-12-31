import { defineConfig } from "vitest/config";
export default defineConfig({ test: { include: ["packages/*/test/**/*.test.{ts,tsx}"], fileParallelism: false, testTimeout: 20000 } });
