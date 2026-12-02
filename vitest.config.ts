import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * The Purchase module's own suite, shaped like the Main ERP's module suites
 * (vitest.config.ts there runs tests/chromia/**): everything lives under
 * tests/purchase/, so after the merge it becomes `npm run test:purchase`
 * with this include and nothing else to move.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/purchase/**/*.test.ts"],
    testTimeout: 60_000,
  },
  resolve: {
    // `server-only` resolves to Next's own empty module, as Next resolves it for server code (as the Main
    // ERP's vitest.purchase.config.ts, 30-11-2026: the final pass's server modules import it).
    alias: [
      { find: /^server-only$/, replacement: fileURLToPath(new URL("./node_modules/next/dist/compiled/server-only/empty.js", import.meta.url)) },
      { find: "@", replacement: fileURLToPath(new URL("./src", import.meta.url)) },
    ],
  },
});
