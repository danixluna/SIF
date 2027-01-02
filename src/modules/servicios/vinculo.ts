/** El servicio de un gasto y a cuál de sus pagos corresponde (EP-10 HU-06, EP-5 HU-06, RT-05). */
import { and, eq, sql } from "drizzle-orm";
import { servicio } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { paraCampo, type Moneda } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { esFecha } from "@/lib/fechas";
import { esUuid } from "@/lib/texto";
import { COMPARTIDO, NECESIDADES } from "@/modules/transacciones/catalogos";

export interface VinculoServicio {
  servicioId?: string;
  /** La fecha del pago que representa. Vacía: un cargo extra, que no cuenta como uno de sus pagos. */
  ocurrencia?: string;
}

/** Lo que el servicio pone en el gasto: su necesidad se hereda (HU-05). Que ese pago no esté ya anotado lo cuida la base (SIFO1). */
export async function leerVinculo(db: Db, perfilId: string, v: VinculoServicio) {
  if (!v.servicioId) return null;
  const [s] = esUuid(v.servicioId)
    ? await db.select({ necesidad: servicio.necesidad, proveedorId: servicio.proveedorId }).from(servicio).where(and(eq(servicio.perfilId, perfilId), eq(servicio.id, v.servicioId)))
    : [];
  if (!s) throw new ErrorSif("Ese servicio no existe en tu perfil.");
  if (v.ocurrencia && !esFecha(v.ocurrencia)) throw new ErrorSif("Elige qué pago del servicio es.");
  return {
    proveedorId: s.proveedorId,
    fila: { servicioId: v.servicioId, necesidadPercibida: s.necesidad, origenOcurrencia: v.ocurrencia ? ("Servicio" as const) : null, fechaOcurrencia: v.ocurrencia || null },
  };
}

export interface OpcionServicio {
  id: string;
  nombre: string;
  necesidad: keyof typeof NECESIDADES;
  importe: string;
  /** En la que se cobra; la cuenta con que se paga puede ser de otra. */
  moneda: Moneda;
  productoId: string | null;
  categoriaId: string | null;
  proveedorId: string;
  deQuien: string;
  /** Las fechas de sus próximos pagos sin anotar. */
  proximos: string[];
}

/** Los activos, para elegir uno en un gasto. */
export async function opcionesServicio(db: Db, perfilId: string, hoy: string): Promise<OpcionServicio[]> {
  const filas = (await db.execute(sql`
    SELECT s.id::text, s.nombre, s.necesidad, s.importe_actual::text AS importe, s.moneda, s.producto_id::text AS "productoId", s.categoria_id::text AS "categoriaId",
           s.proveedor_id::text AS "proveedorId", COALESCE(s.miembro_predeterminado_id::text, ${COMPARTIDO}) AS "deQuien",
           ARRAY(SELECT p.fecha::text FROM sif.proximos_pagos(s, ${hoy}::date, 6) p) AS proximos
      FROM servicio s WHERE s.perfil_id = ${perfilId} AND s.estado = 'Activo' ORDER BY sif.normalizar_nombre(s.nombre)`)) as unknown as OpcionServicio[];
  return [...filas].map((s) => ({ ...s, importe: paraCampo(s.importe) }));
}
