/**
 * Cuentas por cobrar a terceros (EP-12 HU-04 a HU-06, C3 y C5). Nacen con su gasto (HU-03, movimientos.ts).
 * El estado lo pone la base con cada cobro; el tope y la moneda de un cobro y el monto condonado, también (0014).
 */
import { and, eq, sql } from "drizzle-orm";
import { categoria, cuentaPorCobrar } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { aEntero, formatearMonto, type Moneda } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { exigirFechaPasada } from "@/lib/fechas";
import { esUuid, obligatorio, opcional } from "@/lib/texto";
import { registrarTransaccion } from "@/modules/transacciones/confirmarTransaccion";
import { leerMontoPositivo, leerProducto } from "@/modules/transacciones/movimientos";

export type EstadoPorCobrar = (typeof cuentaPorCobrar.$inferSelect)["estado"];
export const ESTADOS_POR_COBRAR: Record<EstadoPorCobrar, string> = { Pendiente: "Pendiente", Parcial: "Cobrada en parte", Cobrada: "Cobrada", Condonada: "Dada por perdida" };

/** El estado como se lee. Si una devolución o una corrección bajó todo, ya no se debe nada aunque nadie haya pagado. */
export const nombreEstado = (x: { estado: EstadoPorCobrar; monto: string; reducido: string }) => (aEntero(x.monto) === aEntero(x.reducido) ? "Ya no te debe" : ESTADOS_POR_COBRAR[x.estado]);

export interface PorCobrar {
  id: string;
  gastoId: string;
  fecha: string;
  categoria: string;
  quien: string;
  estado: EstadoPorCobrar;
  moneda: Moneda;
  monto: string;
  /** Lo que bajó por devoluciones del gasto (A-2). */
  reducido: string;
  cobrado: string;
  condonado: string;
  pendiente: string;
  aDevolver: string;
  /** Quien pagó el gasto: a favor de quién es (HU-03). */
  acreedores: string[];
  /** Con un miembro elegido, lo que le toca de lo pendiente. */
  suParte: string | null;
  dias: number;
  compromiso: string | null;
  vencida: boolean;
  notas: string | null;
}

export interface TotalPorCobrar {
  moneda: Moneda;
  pendiente: string;
  aDevolver: string;
}

/** HU-05: lo pendiente primero, de lo más antiguo a lo más nuevo. `todas` agrega lo cobrado y lo condonado. */
export async function listarPorCobrar(db: Db, perfilId: string, hoy: string, filtro: { miembroId?: string; todas?: boolean } = {}): Promise<{ filas: PorCobrar[]; totales: TotalPorCobrar[]; cerradas: number }> {
  const miembro = filtro.miembroId && esUuid(filtro.miembroId) ? filtro.miembroId : undefined;
  const parte = (monto: ReturnType<typeof sql>) => (miembro ? sql`(SELECT q.parte FROM sif.parte_titulares(x.perfil_id, g.producto_origen_id, ${monto}) q WHERE q.miembro_id = ${miembro}::uuid)` : monto);
  const abierta = sql`(v.saldo_por_cobrar > 0 OR v.a_devolver > 0)`;
  const desde = sql`
      FROM cuenta_por_cobrar x
      JOIN transaccion g         ON g.perfil_id = x.perfil_id AND g.id = x.transaccion_id
      JOIN vw_saldo_por_cobrar v ON v.perfil_id = x.perfil_id AND v.cuenta_por_cobrar_id = x.id
     CROSS JOIN LATERAL (SELECT COALESCE(sum(a.monto), 0) AS reducido FROM cuenta_por_cobrar_ajuste a
                          WHERE a.perfil_id = x.perfil_id AND a.cuenta_por_cobrar_id = x.id) j
     WHERE x.perfil_id = ${perfilId} ${miembro ? sql`AND ${parte(sql`0::numeric`)} IS NOT NULL` : sql``}`;
  const filas = (await db.execute(sql`
    SELECT y.*, (y.monto_n - y.reducido_n - y.condonado_n - y.pendiente_n + y.devolver_n)::text AS cobrado
      FROM (SELECT x.id::text, g.id::text AS "gastoId", g.fecha_real::text AS fecha, x.estado, g.moneda, x.notas, x.monto AS monto_n, x.monto::text AS monto,
                   (SELECT COALESCE(kp.nombre || ' › ', '') || k.nombre FROM categoria k LEFT JOIN categoria kp ON kp.perfil_id = k.perfil_id AND kp.id = k.categoria_padre_id
                     WHERE k.perfil_id = g.perfil_id AND k.id = g.categoria_id) AS categoria,
                   (SELECT c.nombre FROM contraparte c WHERE c.perfil_id = x.perfil_id AND c.id = x.contraparte_id) AS quien,
                   j.reducido AS reducido_n, j.reducido::text AS reducido,
                   COALESCE(x.monto_condonado, 0) AS condonado_n, COALESCE(x.monto_condonado, 0)::text AS condonado,
                   v.saldo_por_cobrar AS pendiente_n, v.saldo_por_cobrar::text AS pendiente, v.a_devolver AS devolver_n, v.a_devolver::text AS "aDevolver",
                   (SELECT json_agg(m.nombre ORDER BY m.rol, m.nombre) FROM sif.parte_titulares(x.perfil_id, g.producto_origen_id, 0) q
                      JOIN miembro m ON m.perfil_id = x.perfil_id AND m.id = q.miembro_id) AS acreedores,
                   ${miembro ? sql`${parte(sql`v.saldo_por_cobrar`)}::text` : sql`NULL`} AS "suParte",
                   (${hoy}::date - g.fecha_real) AS dias, x.fecha_compromiso::text AS compromiso,
                   COALESCE(x.fecha_compromiso < ${hoy}::date, false) AND v.saldo_por_cobrar > 0 AS vencida,
                   NOT ${abierta} AS cerrada, g.fecha_registro
              ${desde} ${filtro.todas ? sql`` : sql`AND ${abierta}`}) y
      ORDER BY y.cerrada, y.fecha, y.fecha_registro, y.id`)) as unknown as PorCobrar[];
  const totales = (await db.execute(sql`
    SELECT g.moneda, sum(${parte(sql`v.saldo_por_cobrar`)})::text AS pendiente, sum(${parte(sql`v.a_devolver`)})::text AS "aDevolver"
      ${desde} AND ${abierta} GROUP BY g.moneda ORDER BY g.moneda`)) as unknown as TotalPorCobrar[];
  const [n] = (await db.execute(sql`SELECT count(*)::int AS n ${desde} AND NOT ${abierta}`)) as unknown as { n: number }[];
  return { filas: [...filas], totales: [...totales], cerradas: n!.n };
}

/** La cuenta por cobrar, bloqueada, con su saldo y el gasto del que viene. */
async function obtener(db: Db, perfilId: string, id: string) {
  const [x] = esUuid(id)
    ? await db.select().from(cuentaPorCobrar).where(and(eq(cuentaPorCobrar.perfilId, perfilId), eq(cuentaPorCobrar.id, id))).for("update")
    : [];
  if (!x) throw new ErrorSif("Esa cuenta por cobrar no existe en tu perfil.");
  const [v] = (await db.execute(sql`
    SELECT v.moneda, v.saldo_por_cobrar::text AS pendiente, g.producto_origen_id::text AS "pagoId"
      FROM vw_saldo_por_cobrar v JOIN transaccion g ON g.perfil_id = v.perfil_id AND g.id = ${x.transaccionId}::uuid
     WHERE v.perfil_id = ${perfilId} AND v.cuenta_por_cobrar_id = ${id}::uuid`)) as unknown as { moneda: Moneda; pendiente: string; pagoId: string }[];
  return { ...x, ...v! };
}

/**
 * HU-04: un Ingreso de la categoría Reembolsos ligado a la cuenta por cobrar. El dinero es de quien pagó el gasto:
 * si lo pagó una cuenta mancomunada, se reparte entre sus titulares según su porcentaje.
 */
export async function registrarCobro(db: Db, perfilId: string, id: string, datos: { monto: string; productoId: string; fecha: string; notas?: string }, hoy: string, corrige?: string): Promise<{ id: string; monto: string; moneda: Moneda }> {
  const x = await obtener(db, perfilId, id);
  const montoReal = leerMontoPositivo(datos.monto, "lo que te pagó");
  const producto = await leerProducto(db, perfilId, datos.productoId, "Elige a qué cuenta entró el dinero.");
  const [r] = (await db.execute(sql`SELECT ${montoReal}::numeric > ${x.pendiente}::numeric AS excede`)) as unknown as { excede: boolean }[];
  if (r!.excede) throw new ErrorSif(`No puedes cobrar más de lo pendiente, que es ${formatearMonto(x.pendiente, x.moneda)}.`);
  const titulares = [...((await db.execute(sql`
    SELECT pt.miembro_id::text AS "miembroId", pt.porcentaje::text FROM producto_titular pt
     WHERE pt.perfil_id = ${perfilId}
       AND pt.producto_id = COALESCE((SELECT a.cuenta_padre_id FROM apartado a WHERE a.perfil_id = ${perfilId} AND a.id = ${x.pagoId}::uuid), ${x.pagoId}::uuid)`)) as unknown as { miembroId: string; porcentaje: string }[])];
  const unico = titulares.length === 1 ? titulares[0]! : undefined;
  const [reembolsos] = await db.select({ id: categoria.id }).from(categoria).where(and(eq(categoria.perfilId, perfilId), eq(categoria.claveBase, "reembolsos")));
  const cobro = await registrarTransaccion(
    db,
    {
      perfilId,
      estadoTransaccion: "Confirmada",
      tipo: "Ingreso",
      moneda: producto.moneda,
      productoDestinoId: producto.id,
      montoReal,
      fechaReal: exigirFechaPasada(datos.fecha, hoy),
      categoriaId: reembolsos!.id,
      contraparteId: x.contraparteId,
      cuentaPorCobrarId: id,
      ambito: unico ? "Individual" : "Compartido",
      responsableMiembroId: unico?.miembroId,
      notas: opcional(datos.notas, "las notas", 1000),
      transaccionCorregidaId: corrige, // HU-12: el cobro que este reemplaza
    },
    unico ? {} : { reparto: titulares },
  );
  return { id: cobro, monto: montoReal, moneda: producto.moneda };
}

/** HU-06: no mueve dinero. Lo pendiente pasa a ser gasto de quien pagó (vw_transaccion_parte_miembro). */
export async function condonar(db: Db, perfilId: string, id: string, nota: string, hoy: string): Promise<void> {
  const x = await obtener(db, perfilId, id);
  if (x.estado === "Condonada") throw new ErrorSif("Eso ya lo diste por perdido.");
  const motivo = obligatorio(nota, "la nota de por qué lo das por perdido", 500);
  await db
    .update(cuentaPorCobrar)
    .set({ estado: "Condonada", fechaCondonacion: hoy, notas: [x.notas, motivo].filter(Boolean).join("\n") })
    .where(and(eq(cuentaPorCobrar.perfilId, perfilId), eq(cuentaPorCobrar.id, id)));
}
