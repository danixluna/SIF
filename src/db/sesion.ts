import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

type Db = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;

/**
 * Corre `fn` dentro de una transacción de base de datos con la identidad de la persona:
 * rol `authenticated` y el `sub` de su JWT, igual que una petición a Supabase. Así la RLS aplica
 * aunque la conexión de DATABASE_URL tenga permisos de dueño (docs/adr/0006 y 0009).
 * Todo lo que el servidor hace a nombre de una persona pasa por aquí; los procesos del sistema no.
 * `usuarioId` sale de supabase.auth.getUser() en el servidor, nunca de lo que mande el navegador.
 */
export async function comoUsuario<T>(db: Db, usuarioId: string, fn: (tx: Db) => Promise<T>): Promise<T> {
  if (!/^[0-9a-f-]{36}$/i.test(usuarioId)) throw new Error("usuarioId no es un UUID");
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('request.jwt.claims', ${JSON.stringify({ sub: usuarioId, role: "authenticated" })}, true)`);
    await tx.execute(sql`SET LOCAL ROLE authenticated`);
    return fn(tx as unknown as Db);
  });
}
