/**
 * Compras a meses sin intereses dentro de una tarjeta de crédito (EP-4 HU-12 a HU-14, T-1). El Gasto por el total ya subió lo que
 * se debe; el plan solo dice cuánto toca en cada corte, y sus cálculos viven en la base (0019).
 */
import { and, eq, sql } from "drizzle-orm";
import { compraMeses, deuda } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { esCero, formatearMonto, type Moneda } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { esUuid, leerEntero, obligatorio } from "@/lib/texto";
import { obtenerProducto } from "@/modules/productos/cuentas";
import { registrarTransaccion } from "@/modules/transacciones/confirmarTransaccion";
import { leerMeses, leerMontoPositivo } from "@/modules/transacciones/movimientos";

export interface CompraMeses {
  id: string;
  deudaId: string;
  tarjeta: string;
  moneda: Moneda;
  /** El movimiento que la agregó; null si ya estaba en el saldo de la tarjeta. */
  transaccionId: string | null;
  descripcion: string;
  fecha: string;
  total: string;
  meses: number;
  /** Las que ya llegaron en un corte, también las de antes de SIF. */
  cobradas: number;
  /** Lo que llega en los siguientes cortes; "0" si ya terminó o se canceló. */
  porVencer: string;
  proximoCorte: string | null;
  proximoMonto: string | null;
  /** Lo que falta llega en más de un corte. */
  adelantable: boolean;
  cancelada: boolean;
}

/** Las de una tarjeta, primero las que siguen; o la de un movimiento. */
export async function comprasMeses(db: Db, perfilId: string, de: { deudaId: string } | { transaccionId: string }, hoy: string): Promise<CompraMeses[]> {
  const filas = await db.execute(sql`
    SELECT x.id::text, x.deuda_id::text AS "deudaId", d.nombre AS tarjeta, p.moneda, x.transaccion_id::text AS "transaccionId", x.fecha::text, x.monto_total::text AS total, x.meses,
           COALESCE(x.descripcion, k.nombre, NULLIF(left(t.notas, 60), ''), c.nombre) AS descripcion,
           x.meses - q.faltan AS cobradas, q.por_vencer::text AS "porVencer", q.proximo::text AS "proximoCorte",
           (SELECT sum(m.monto)::text FROM compra_meses_mensualidad m WHERE m.perfil_id = x.perfil_id AND m.compra_meses_id = x.id AND m.fecha_corte = q.proximo) AS "proximoMonto",
           q.cortes > 1 AS adelantable, x.fecha_cancelacion IS NOT NULL AS cancelada
      FROM compra_meses x
      JOIN deuda d    ON d.perfil_id = x.perfil_id AND d.id = x.deuda_id
      JOIN producto p ON p.perfil_id = x.perfil_id AND p.id = x.deuda_id
      LEFT JOIN transaccion t ON t.perfil_id = x.perfil_id AND t.id = x.transaccion_id
      LEFT JOIN contraparte k ON k.perfil_id = t.perfil_id AND k.id = t.contraparte_id
      LEFT JOIN categoria c   ON c.perfil_id = t.perfil_id AND c.id = t.categoria_id
     CROSS JOIN LATERAL (
           SELECT count(*)::int AS faltan, count(DISTINCT m.fecha_corte)::int AS cortes, COALESCE(sum(m.monto), 0) AS por_vencer, min(m.fecha_corte) AS proximo
             FROM compra_meses_mensualidad m
            WHERE m.perfil_id = x.perfil_id AND m.compra_meses_id = x.id AND m.fecha_corte > ${hoy}::date AND x.fecha_cancelacion IS NULL) q
     WHERE x.perfil_id = ${perfilId} AND ${"deudaId" in de ? sql`x.deuda_id = ${de.deudaId}::uuid AND x.fecha_cancelacion IS NULL` : sql`x.transaccion_id = ${de.transaccionId}::uuid`}
     ORDER BY q.faltan = 0, q.proximo, x.fecha DESC, x.id`);
  return [...(filas as unknown as CompraMeses[])];
}

export interface CompraEmpezada {
  descripcion: string;
  total: string;
  meses: string;
  /** Cuántas mensualidades faltan, con la del corte elegido. */
  faltan: string;
  /** "ultimo": la primera que falta ya llegó en el último corte; si no, llega en el próximo. */
  desde?: string;
  /** Lo que falta ya está dentro de lo que se debe en la tarjeta. Si no, se agrega con un Ajuste. */
  enSaldo: boolean;
}

/** HU-13: una compra que empezó antes de SIF. No es un gasto nuevo: o ya está en el saldo, o lo sube un Ajuste por lo que falta. */
export async function registrarCompraEmpezada(db: Db, perfilId: string, deudaId: string, datos: CompraEmpezada, hoy: string): Promise<{ resto: string; moneda: Moneda }> {
  const { moneda, estado } = await obtenerProducto(db, perfilId, deudaId, ["Deuda"]);
  const [d] = await db.select({ tipo: deuda.tipo, saldo: deuda.saldoPendiente }).from(deuda).where(and(eq(deuda.perfilId, perfilId), eq(deuda.id, deudaId)));
  if (d!.tipo !== "TarjetaCredito") throw new ErrorSif("Las compras a meses se registran dentro de una tarjeta de crédito.");
  if (estado === "Inactivo") throw new ErrorSif("Esa tarjeta está archivada. Recupérala primero.");
  const descripcion = obligatorio(datos.descripcion, "qué compraste", 100);
  const total = leerMontoPositivo(datos.total, "el total de la compra");
  const meses = leerMeses(datos.meses, total);
  const faltan = leerEntero(datos.faltan, "cuántas mensualidades faltan", meses);
  const [r] = (await db.execute(sql`
    SELECT x.resto::text, x.resto > d.saldo_pendiente AS excede, CASE WHEN ${datos.desde === "ultimo"} THEN sif.corte_anterior(d, ${hoy}::date) ELSE ${hoy}::date END::text AS fecha
      FROM deuda d CROSS JOIN (SELECT sif.resto_a_meses(${total}::numeric, ${meses}::integer, ${meses - faltan}::integer) AS resto) x
     WHERE d.perfil_id = ${perfilId} AND d.id = ${deudaId}::uuid`)) as unknown as { resto: string; excede: boolean; fecha: string }[];
  const { resto, excede, fecha } = r!;
  if (datos.enSaldo && excede)
    throw new ErrorSif(`De esa compra faltan ${formatearMonto(resto, moneda)}, más de lo que se debe en la tarjeta (${formatearMonto(d!.saldo, moneda)}). Si aún no está en ese saldo, márcalo para sumarla.`);
  const transaccionId = datos.enSaldo
    ? null
    : await registrarTransaccion(db, {
        perfilId, estadoTransaccion: "Confirmada", tipo: "Ajuste", moneda, productoDestinoId: deudaId, montoReal: resto, fechaReal: fecha,
        notas: `Compra a meses que ya había empezado: ${descripcion}. Faltan ${faltan} de ${meses}.`,
      });
  await db.execute(sql`SELECT sif.registrar_compra_meses(${perfilId}::uuid, ${deudaId}::uuid, ${transaccionId}::uuid, ${descripcion}, ${total}::numeric, ${meses}::integer, ${meses - faltan}::integer, ${fecha}::date)`);
  return { resto, moneda };
}

async function suya(db: Db, perfilId: string, id: string) {
  const [c] = esUuid(id) ? await db.select().from(compraMeses).where(and(eq(compraMeses.perfilId, perfilId), eq(compraMeses.id, id))).for("update") : [];
  if (!c || c.fechaCancelacion) throw new ErrorSif("Esa compra a meses no existe en tu tarjeta.");
  return c;
}

/** HU-14: el banco cobra de una vez lo que falta, en el próximo corte. Lo que se debe no cambia. */
export async function adelantarCompra(db: Db, perfilId: string, id: string, hoy: string): Promise<void> {
  await suya(db, perfilId, id);
  const [r] = (await db.execute(sql`SELECT COALESCE(sum(monto), 0)::text AS falta FROM compra_meses_mensualidad WHERE perfil_id = ${perfilId} AND compra_meses_id = ${id}::uuid AND fecha_corte > ${hoy}::date`)) as unknown as { falta: string }[];
  if (esCero(r!.falta)) throw new ErrorSif("De esa compra ya no falta ninguna mensualidad.");
  await db.execute(sql`SELECT sif.adelantar_compra_meses(${perfilId}::uuid, ${id}::uuid, ${hoy}::date)`);
}

/** Una que ya estaba en el saldo y se registró por error. Las demás se quitan al deshacer su movimiento. */
export async function quitarCompra(db: Db, perfilId: string, id: string): Promise<void> {
  const c = await suya(db, perfilId, id);
  if (c.transaccionId) throw new ErrorSif("Para quitar esa compra, deshaz su movimiento: así también se corrige lo que se debe.");
  await db.execute(sql`SELECT sif.quitar_compra_meses(${perfilId}::uuid, ${id}::uuid)`);
}
