/** El concepto del presupuesto en el que cuenta un movimiento (EP-10 HU-06, EP-9 HU-05). */
import { and, eq, sql } from "drizzle-orm";
import { conceptoPresupuestal } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { ErrorSif } from "@/lib/errores";
import { esUuid } from "@/lib/texto";
import { MOVIMIENTO_DE, type OpcionConcepto, type TipoConcepto } from "./catalogos";

export interface VinculoConcepto {
  conceptoId?: string;
  /** La fecha que representa, si se generó desde el concepto (RT-05). */
  ocurrencia?: string;
}

export const SIN_CONCEPTO = { conceptoPresupuestalId: null };

/** null si no se eligió ninguno. Que sea del tipo correcto y de un mes abierto lo cuida la base (SIFV1, SIFV4). */
export async function leerConcepto(db: Db, perfilId: string, v: VinculoConcepto | undefined) {
  if (!v?.conceptoId) return null;
  const [c] = esUuid(v.conceptoId) ? await db.select({ id: conceptoPresupuestal.id }).from(conceptoPresupuestal).where(and(eq(conceptoPresupuestal.perfilId, perfilId), eq(conceptoPresupuestal.id, v.conceptoId))) : [];
  if (!c) throw new ErrorSif("Ese renglón del presupuesto no existe en tu perfil.");
  return { conceptoPresupuestalId: c.id, origenOcurrencia: v.ocurrencia ? ("ConceptoPresupuestal" as const) : null, fechaOcurrencia: v.ocurrencia || null };
}

/** Los de meses abiertos que se eligen a mano. Los de un servicio, una deuda o una meta se reconocen solos. */
export async function opcionesConcepto(db: Db, perfilId: string): Promise<OpcionConcepto[]> {
  const filas = (await db.execute(sql`
    SELECT c.id::text, c.nombre, p.periodo, c.tipo FROM concepto_presupuestal c JOIN presupuesto p ON p.perfil_id = c.perfil_id AND p.id = c.presupuesto_id
     WHERE c.perfil_id = ${perfilId} AND p.estado = 'Abierto' AND c.estado = 'Activo' AND c.meta_financiera_id IS NULL AND c.tipo IN ('GastoOperativo', 'IngresoEsperado', 'AhorroProgramado')
     ORDER BY p.periodo, sif.normalizar_nombre(c.nombre), c.id`)) as unknown as (Omit<OpcionConcepto, "movimiento"> & { tipo: TipoConcepto })[];
  return [...filas].map(({ tipo, ...c }) => ({ ...c, movimiento: MOVIMIENTO_DE[tipo] }));
}
