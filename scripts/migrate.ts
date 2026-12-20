/**
 * Aplica las migraciones SQL de db/migrations en orden, una sola vez cada una.
 * Ver docs/adr/0005-migraciones-y-despliegues.md.
 *
 *   npm run db:migrate                 aplica lo pendiente sobre DATABASE_URL
 *   npm run db:migrate -- --shim       antes aplica db/test/supabase-shim.sql (PostgreSQL sin Supabase)
 *
 * Cada migración corre en su propia transacción y se registra en migraciones.aplicada,
 * con el hash del archivo: si un archivo ya aplicado cambia, el comando falla en lugar de ignorarlo.
 * Una migración aplicada no se edita; el cambio va en una migración nueva.
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";

const raiz = path.resolve(import.meta.dirname, "..");
const carpeta = path.join(raiz, "db", "migrations");
const shim = path.join(raiz, "db", "test", "supabase-shim.sql");

/** SSL obligatorio fuera de la máquina local (Supabase), salvo que la cadena ya diga sslmode. */
export function opcionesSsl(url: string): { ssl?: "require" } {
  const { hostname, searchParams } = new URL(url);
  const local = ["localhost", "127.0.0.1", "::1"].includes(hostname);
  return local || searchParams.has("sslmode") ? {} : { ssl: "require" };
}

export async function migrar(url: string, opciones: { shim?: boolean; silencioso?: boolean } = {}) {
  const sql = postgres(url, { max: 1, onnotice: () => {}, ...opcionesSsl(url) });
  const log = (m: string) => {
    if (!opciones.silencioso) console.log(m);
  };
  try {
    if (opciones.shim) {
      await sql.unsafe(await readFile(shim, "utf8"));
      log("shim de Supabase aplicado");
    }
    await sql.unsafe(`
      CREATE SCHEMA IF NOT EXISTS migraciones;
      CREATE TABLE IF NOT EXISTS migraciones.aplicada (
        version    text PRIMARY KEY,
        sha256     text NOT NULL,
        aplicada_en timestamptz NOT NULL DEFAULT now()
      );`);
    const archivos = (await readdir(carpeta)).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
    const aplicadas = new Map(
      (await sql<{ version: string; sha256: string }[]>`SELECT version, sha256 FROM migraciones.aplicada`).map(
        (r) => [r.version, r.sha256],
      ),
    );
    for (const archivo of archivos) {
      const contenido = await readFile(path.join(carpeta, archivo), "utf8");
      const hash = createHash("sha256").update(contenido).digest("hex");
      const previo = aplicadas.get(archivo);
      if (previo) {
        if (previo !== hash) {
          throw new Error(`${archivo} cambió después de aplicarse. Crea una migración nueva en lugar de editarla.`);
        }
        continue;
      }
      await sql.begin(async (tx) => {
        await tx.unsafe(contenido);
        await tx`INSERT INTO migraciones.aplicada (version, sha256) VALUES (${archivo}, ${hash})`;
      });
      log(`aplicada ${archivo}`);
    }
  } finally {
    await sql.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("Falta DATABASE_URL");
    process.exit(1);
  }
  migrar(url, { shim: process.argv.includes("--shim") }).catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
