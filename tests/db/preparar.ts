import type { TestProject } from "vitest/node";
import postgres from "postgres";
import { migrar } from "../../scripts/migrate";

/**
 * Crea una base de datos nueva para la corrida, le aplica el shim de Supabase y todas las migraciones.
 * DATABASE_URL apunta a un PostgreSQL real con permiso para crear bases (en CI, el servicio postgres).
 */
export default async function preparar(project: TestProject) {
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("Las pruebas necesitan DATABASE_URL hacia un PostgreSQL real (ver README).");
  const nombre = `sif_prueba_${process.pid}`;
  const admin = postgres(base, { max: 1, onnotice: () => {} });
  await admin.unsafe(`DROP DATABASE IF EXISTS ${nombre}`);
  await admin.unsafe(`CREATE DATABASE ${nombre}`);
  await admin.end();

  const url = new URL(base);
  url.pathname = `/${nombre}`;
  await migrar(url.toString(), { shim: true, silencioso: true });
  project.provide("urlPrueba", url.toString());

  return async () => {
    const limpiar = postgres(base, { max: 1, onnotice: () => {} });
    await limpiar.unsafe(`DROP DATABASE IF EXISTS ${nombre} WITH (FORCE)`);
    await limpiar.end();
  };
}

declare module "vitest" {
  export interface ProvidedContext {
    urlPrueba: string;
  }
}
