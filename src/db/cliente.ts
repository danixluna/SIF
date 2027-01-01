import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as esquema from "./generado/schema";
import { opcionesSsl } from "./ssl";

/**
 * Cliente de Drizzle para el servidor (rutas de API, acciones del servidor y procesos).
 * Usa DATABASE_URL; en Supabase, la cadena del "transaction pooler" con prepare: false.
 * Nunca se importa desde un componente de cliente.
 */
export function crearCliente(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("Falta DATABASE_URL");
  const conexion = postgres(url, { prepare: false, idle_timeout: 20, ...opcionesSsl(url) });
  return { db: drizzle(conexion, { schema: esquema }), cerrar: () => conexion.end() };
}

export { esquema };
