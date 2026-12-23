import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Mirrors the "@/*" -> "src/*" alias from tsconfig.json
    alias: { "@": path.resolve(__dirname, "src") },
  },
  test: {
    include: ["src/**/*.test.ts"],
    // The in-memory Postgres (PGlite) is a large WebAssembly module. On a machine with
    // little free RAM, V8's optimising compiler can run out of memory while compiling it
    // ("Fatal process out of memory: Zone"). The basic compiler is plenty fast for tests.
    execArgv: ["--liftoff-only"],
  },
});
