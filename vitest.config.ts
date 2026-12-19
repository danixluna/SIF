import path from "node:path";
import { defineConfig } from "vitest/config";

// Las pruebas de base de datos corren contra un PostgreSQL real (docs/adr/0007-pruebas-postgresql-real.md).
// tests/db/preparar.ts crea una base nueva, le aplica el shim de Supabase y todas las migraciones.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/db/preparar.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
