/** Etiquetas de un movimiento (EP-10 HU-13): varias por movimiento, y se reutilizan en el perfil. */
import { and, eq, inArray, sql } from "drizzle-orm";
import { etiqueta, transaccionEtiqueta } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { ErrorSif } from "@/lib/errores";
import { normalizar, obligatorio } from "@/lib/texto";

const MAXIMO = 10;

export interface Etiqueta {
  id: string;
  nombre: string;
}

/** Las que tiene algún movimiento, para elegir y para filtrar. */
export async function opcionesEtiqueta(db: Db, perfilId: string): Promise<Etiqueta[]> {
  const filas = await db.execute(sql`
    SELECT e.id::text, e.nombre FROM etiqueta e
     WHERE e.perfil_id = ${perfilId} AND EXISTS (SELECT 1 FROM transaccion_etiqueta x WHERE x.perfil_id = e.perfil_id AND x.etiqueta_id = e.id)
     ORDER BY sif.normalizar_nombre(e.nombre)`);
  return [...(filas as unknown as Etiqueta[])];
}

export async function etiquetasDe(db: Db, perfilId: string, transaccionId: string): Promise<string[]> {
  const filas = (await db.execute(sql`
    SELECT e.nombre FROM transaccion_etiqueta x JOIN etiqueta e ON e.perfil_id = x.perfil_id AND e.id = x.etiqueta_id
     WHERE x.perfil_id = ${perfilId} AND x.transaccion_id = ${transaccionId}::uuid ORDER BY sif.normalizar_nombre(e.nombre)`)) as unknown as { nombre: string }[];
  return [...filas].map((f) => f.nombre);
}

/** Deja al movimiento justo con estas. Una que ya existe se reutiliza aunque cambien mayúsculas o acentos (RT-06). */
export async function guardarEtiquetas(db: Db, perfilId: string, transaccionId: string, nombres: string[]): Promise<void> {
  // Si se repite, queda como se escribió primero.
  const unicas = new Map(nombres.filter((n) => n.trim()).reverse().map((n) => [normalizar(n), obligatorio(n, "la etiqueta", 40)]));
  if (unicas.size > MAXIMO) throw new ErrorSif(`Un movimiento puede llevar hasta ${MAXIMO} etiquetas.`);
  // Dos movimientos a la vez con la misma etiqueta nueva no deben crearla dos veces.
  await db.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('etiqueta:' || ${perfilId}, 0))`);
  const ids: string[] = [];
  for (const nombre of unicas.values()) {
    const [ya] = await db.select({ id: etiqueta.id }).from(etiqueta).where(and(eq(etiqueta.perfilId, perfilId), sql`sif.normalizar_nombre(${etiqueta.nombre}) = sif.normalizar_nombre(${nombre})`)).limit(1);
    ids.push(ya?.id ?? (await db.insert(etiqueta).values({ perfilId, nombre }).returning({ id: etiqueta.id }))[0]!.id);
  }
  const suyas = and(eq(transaccionEtiqueta.perfilId, perfilId), eq(transaccionEtiqueta.transaccionId, transaccionId));
  const tenia = (await db.select({ id: transaccionEtiqueta.etiquetaId }).from(transaccionEtiqueta).where(suyas)).map((f) => f.id);
  const sobran = tenia.filter((id) => !ids.includes(id));
  const faltan = ids.filter((id) => !tenia.includes(id));
  if (sobran.length > 0) await db.delete(transaccionEtiqueta).where(and(suyas, inArray(transaccionEtiqueta.etiquetaId, sobran)));
  if (faltan.length > 0) await db.insert(transaccionEtiqueta).values(faltan.map((etiquetaId) => ({ perfilId, transaccionId, etiquetaId })));
}
