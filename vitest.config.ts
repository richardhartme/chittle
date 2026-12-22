import path from "node:path";

import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    // Component tests opt in to jsdom with a `// @vitest-environment jsdom` docblock.
    environment: "node",
    exclude: [...configDefaults.exclude, ".next/**"],
    setupFiles: ["src/test/setup.ts"],
    unstubEnvs: true,
    unstubGlobals: true,
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/test/**", "src/db/seed.ts", "src/db/seed-demo.ts"],
    },
  },
});
