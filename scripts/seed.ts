/**
 * Carga los catálogos base de db/seed (idempotentes). Las categorías base no van aquí:
 * se copian a cada perfil al crearlo (trigger trg_perfil_categorias_base).
 *   npm run db:seed
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import { opcionesSsl } from "../src/db/ssl";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Falta DATABASE_URL");
  process.exit(1);
}
const carpeta = path.resolve(import.meta.dirname, "..", "db", "seed");
const sql = postgres(url, { max: 1, onnotice: () => {}, ...opcionesSsl(url) });
try {
  for (const archivo of (await readdir(carpeta)).filter((f) => f.endsWith(".sql")).sort()) {
    const contenido = await readFile(path.join(carpeta, archivo), "utf8");
    await sql.begin((tx) => tx.unsafe(contenido));
    console.log(`cargado ${archivo}`);
  }
} finally {
  await sql.end();
}
