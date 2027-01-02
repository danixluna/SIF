/**
 * confirmarTransaccion (D2): el servicio único que registra y confirma transacciones.
 *
 * Los saldos los mueve la base de datos en el mismo INSERT o UPDATE (trg_transaccion_aplicar →
 * sif.aplicar_transaccion), así ningún otro camino puede cambiarlos (docs/adr/0008-confirmar-transaccion.md).
 * Este módulo agrupa en una sola transacción de base de datos el alta y sus filas hijas
 * (reparto y cuentas por cobrar), que después de confirmar ya no cambian (P-02).
 * Los montos viajan como texto con hasta 4 decimales: nunca como number de JavaScript (RT-04).
 */
import { and, eq, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { cuentaPorCobrar, cuentaPorCobrarAjuste, transaccion, transaccionReparto } from "@/db/generado/schema";
import { ErrorSif } from "@/lib/errores";

type Db = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;
export type NuevaTransaccion = typeof transaccion.$inferInsert;

export interface Hijas {
  reparto?: Omit<typeof transaccionReparto.$inferInsert, "transaccionId" | "perfilId">[];
  cuentasPorCobrar?: Omit<typeof cuentaPorCobrar.$inferInsert, "transaccionId" | "perfilId">[];
  /** De un Gasto con una tarjeta de crédito: a cuántos meses sin intereses (T-1). */
  meses?: number | null;
  /** De una reversión: lo que baja lo que debe cada tercero (A-2). */
  ajustes?: { cuentaPorCobrarId: string; monto: string }[];
}

const MONTO = /^\d{1,15}(\.\d{1,4})?$/;

function validarMontos(t: Partial<NuevaTransaccion>) {
  for (const campo of ["montoReal", "montoEsperado", "montoDestino"] as const) {
    const v = t[campo];
    if (v != null && !MONTO.test(v)) throw new Error(`${campo} debe ser texto con hasta 4 decimales (recibí ${v})`);
  }
}

/**
 * Registra una transacción (Planeada o Confirmada) con sus filas hijas, en una sola transacción de base de datos.
 * Si queda Confirmada, los saldos cambian en el mismo paso. Devuelve el Id.
 */
export async function registrarTransaccion(db: Db, datos: NuevaTransaccion, hijas: Hijas = {}): Promise<string> {
  validarMontos(datos);
  return db.transaction(async (tx) => {
    const [fila] = await tx
      .insert(transaccion)
      .values({ ...datos, moneda: datos.moneda ?? "MXN" }) // la moneda real la pone la base (P1-15)
      .returning({ id: transaccion.id });
    const id = fila!.id;
    await guardarHijas(tx, id, datos, hijas);
    return id;
  });
}

/** Lo que va con la transacción, en la misma transacción de base de datos (P-02). */
async function guardarHijas(tx: Db, id: string, datos: NuevaTransaccion, hijas: Hijas): Promise<void> {
  if (hijas.reparto?.length || hijas.cuentasPorCobrar?.length) {
    await tx.execute(sql`SELECT sif.permitir_hijas(${id}::uuid)`);
    if (hijas.reparto?.length) {
      await tx.insert(transaccionReparto).values(hijas.reparto.map((r) => ({ ...r, transaccionId: id, perfilId: datos.perfilId })));
    }
    if (hijas.cuentasPorCobrar?.length) {
      await tx.insert(cuentaPorCobrar).values(hijas.cuentasPorCobrar.map((c) => ({ ...c, transaccionId: id, perfilId: datos.perfilId })));
    }
  }
  if (hijas.ajustes?.length) {
    await tx.insert(cuentaPorCobrarAjuste).values(hijas.ajustes.map((a) => ({ ...a, perfilId: datos.perfilId, transaccionReversionId: id, fecha: datos.fechaReal! })));
  }
  if (hijas.meses) {
    await tx.execute(sql`SELECT sif.registrar_compra_meses(${datos.perfilId}::uuid, ${datos.productoOrigenId}::uuid, ${id}::uuid, NULL,
      ${datos.montoReal}::numeric, ${hijas.meses}::integer, 0, ${datos.fechaReal}::date)`);
  }
}

/** Lo que puede quedar vacío al reescribir una Planeada. */
const SIN_LLENAR = {
  productoOrigenId: null, productoDestinoId: null, categoriaId: null, tarjetaId: null, contraparteId: null, ambito: null, responsableMiembroId: null, montoDestino: null, tipoCambioAplicado: null,
} satisfies Partial<NuevaTransaccion>;

/**
 * Reescribe una Planeada con sus filas hijas (EP-10 HU-02 y HU-03). Si queda Confirmada, los saldos cambian en el mismo paso.
 * Conserva lo que no viene en `datos`: lo esperado al confirmar, y su servicio.
 */
export async function guardarPlaneada(db: Db, id: string, datos: NuevaTransaccion, hijas: Hijas = {}): Promise<void> {
  validarMontos(datos);
  await db.transaction(async (tx) => {
    const suya = and(eq(transaccion.perfilId, datos.perfilId), eq(transaccion.id, id));
    await tx.delete(transaccionReparto).where(and(eq(transaccionReparto.perfilId, datos.perfilId), eq(transaccionReparto.transaccionId, id)));
    const filas = await tx.update(transaccion).set({ ...SIN_LLENAR, ...datos }).where(and(suya, eq(transaccion.estadoTransaccion, "Planeada"))).returning({ id: transaccion.id });
    if (filas.length === 0) throw new ErrorSif("Ese movimiento ya no está planeado.");
    await guardarHijas(tx, id, datos, hijas);
  });
}

/** Confirma una Planeada con su fecha y monto reales (y, entre monedas, monto destino y tipo de cambio). */
export async function confirmarPlaneada(
  db: Db,
  c: { perfilId: string; id: string; fechaReal: string; montoReal: string; montoDestino?: string; tipoCambio?: string },
) {
  validarMontos({ montoReal: c.montoReal, montoDestino: c.montoDestino });
  await db.execute(sql`SELECT sif.confirmar_planeada(${c.perfilId}::uuid, ${c.id}::uuid, ${c.fechaReal}::date,
    ${c.montoReal}::numeric, ${c.montoDestino ?? null}::numeric, ${c.tipoCambio ?? null}::numeric)`);
}

/** Diferencias entre los saldos guardados y los que dan las transacciones confirmadas (vacío si todo cuadra). */
export async function recalcularSaldos(db: Db, perfilId: string) {
  const filas = await db.execute(sql`SELECT tabla, registro_id, guardado::text, calculado::text, diferencia::text
                                       FROM sif.recalcular_saldos(${perfilId}::uuid)`);
  return filas as unknown as { tabla: string; registro_id: string; guardado: string; calculado: string; diferencia: string }[];
}
