/** La meta a la que suma o de la que resta un movimiento (EP-8 HU-09, EP-10 HU-06). */
import { and, eq, sql } from "drizzle-orm";
import { metaFinanciera } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { ErrorSif } from "@/lib/errores";
import { esUuid } from "@/lib/texto";
import type { OpcionMeta, Sentido } from "./catalogos";

export interface VinculoMeta {
  metaId?: string;
  /** Solo si la meta no tiene destino; con él se deduce (A-4). */
  sentido?: string;
}
interface Movimiento {
  tipo: string;
  productoOrigenId?: string | null;
  productoDestinoId?: string | null;
}

export const SIN_META = { metaFinancieraId: null, sentidoMeta: null };

/** Hacia el destino de la meta es una aportación; desde él, un retiro. null si no lo toca. */
const deducir = (destinoId: string, m: Movimiento): Sentido | null => (m.productoDestinoId === destinoId ? "Aportacion" : m.productoOrigenId === destinoId ? "Retiro" : null);

/** null si no se eligió una meta. Que el retiro no pase de lo acumulado lo cuida la base (SIFA2). */
export async function leerMeta(db: Db, perfilId: string, v: VinculoMeta | undefined, m: Movimiento): Promise<{ metaFinancieraId: string; sentidoMeta: Sentido } | null> {
  if (!v?.metaId) return null;
  if (m.tipo !== "Ingreso" && m.tipo !== "Transferencia") throw new ErrorSif("Solo un ingreso o una transferencia se liga a una meta.");
  const [meta] = esUuid(v.metaId)
    ? await db.select({ nombre: metaFinanciera.nombre, destinoId: metaFinanciera.destinoProductoId }).from(metaFinanciera).where(and(eq(metaFinanciera.perfilId, perfilId), eq(metaFinanciera.id, v.metaId)))
    : [];
  if (!meta) throw new ErrorSif("Esa meta no existe en tu perfil.");
  const sentido = meta.destinoId ? deducir(meta.destinoId, m) : m.tipo === "Ingreso" ? "Aportacion" : v.sentido;
  if (!sentido) throw new ErrorSif(meta.destinoId ? `Ese movimiento no entra ni sale de la cuenta de ${meta.nombre}. Elige otra meta o ninguna.` : `Elige si es una aportación a ${meta.nombre} o un retiro.`);
  if (sentido !== "Aportacion" && sentido !== "Retiro") throw new ErrorSif("Elige si es una aportación o un retiro.");
  return { metaFinancieraId: v.metaId, sentidoMeta: sentido };
}

/** Un movimiento que ya tenía meta y cambia de cuentas: su sentido se deduce otra vez, y si ya no toca el destino, deja de ser de ella. */
export async function conservarMeta(db: Db, perfilId: string, antes: { metaFinancieraId: string | null; sentidoMeta: Sentido | null }, m: Movimiento) {
  if (!antes.metaFinancieraId) return SIN_META;
  const [meta] = await db.select({ destinoId: metaFinanciera.destinoProductoId }).from(metaFinanciera).where(and(eq(metaFinanciera.perfilId, perfilId), eq(metaFinanciera.id, antes.metaFinancieraId)));
  const sentido = meta?.destinoId ? deducir(meta.destinoId, m) : antes.sentidoMeta;
  return sentido ? { metaFinancieraId: antes.metaFinancieraId, sentidoMeta: sentido } : SIN_META;
}

/** Las que no se han cancelado, primero las activas. */
export async function opcionesMeta(db: Db, perfilId: string): Promise<OpcionMeta[]> {
  return [
    ...((await db.execute(sql`
      SELECT id::text, nombre, estado = 'Activa' AS activa, destino_producto_id::text AS "destinoId" FROM meta_financiera
       WHERE perfil_id = ${perfilId} AND estado <> 'Cancelada' ORDER BY estado <> 'Activa', sif.normalizar_nombre(nombre), id`)) as unknown as OpcionMeta[]),
  ];
}
