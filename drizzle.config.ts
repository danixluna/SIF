import { defineConfig } from "drizzle-kit";

// Las migraciones se escriben a mano en SQL (db/migrations) y se aplican con scripts/migrate.ts.
// drizzle-kit solo se usa para leer el esquema ya migrado y generar los tipos de Drizzle (npm run db:pull).
// Ver docs/adr/0002-orm-drizzle.md.
export default defineConfig({
  dialect: "postgresql",
  out: "./src/db/generado",
  schemaFilter: ["public"],
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
  introspect: { casing: "camel" },
});
