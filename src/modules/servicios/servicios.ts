/**
 * Servicios recurrentes (EP-5). Un servicio no mueve dinero: dice qué se paga, cuándo y cuánto, y de ahí salen sus gastos, planeados o ya
 * pagados (EP-10). Sus fechas las calcula la base (sif.proximos_pagos, 0020): siempre desde la primera (RT-05, S-3).
 */
import { and, eq, inArray, sql, type SQLWrapper } from "drizzle-orm";
import { categoria, miembro, servicio, transaccion, transaccionReparto } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { estimarEnOtra, montoONada, type Moneda } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { esFecha, exigirFechaPasada } from "@/lib/fechas";
import { esUuid, obligatorio, opcional } from "@/lib/texto";
import { resolverContraparte, type ContraparteElegida } from "@/modules/contrapartes/contrapartes";
import { tipoCambioEn } from "@/modules/productos/tipoCambio";
import { COMPARTIDO, NECESIDADES, type ESTADOS } from "@/modules/transacciones/catalogos";
import { nombreProducto } from "@/modules/transacciones/consultas";
import { leerMontoPositivo, leerProducto, PUEDE_CAMBIAR_SERVICIO } from "@/modules/transacciones/movimientos";
import { leerVinculo } from "./vinculo";
import { CONTRATOS, METODOS_PAGO, MONEDAS, PERIODICIDADES, TIPOS_SERVICIO, type TipoServicio } from "./catalogos";

export interface DatosServicio {
  nombre: string;
  proveedor: ContraparteElegida;
  tipo: string;
  /** En la moneda en que se cobra. */
  importe: string;
  /** En la que cobra el proveedor, sin importar con qué se pague (U-8). */
  moneda: string;
  /** La de su primer pago, o la del siguiente si ya lo tenías. Las demás se cuentan desde ahí. */
  fechaPago: string;
  /** Si fechaPago es la del último pago, que ya se hizo (U-9). Sin decirlo, al editar queda como estaba mientras no cambie la fecha. */
  ultimoPago?: boolean;
  /** El gasto ya registrado que fue ese último pago. */
  pagoId?: string;
  periodicidad: string;
  /** Con qué se paga. Puede ser de otra moneda: lo que sale de ahí se captura en cada pago. */
  productoId?: string;
  categoriaId?: string;
  metodoPago?: string;
  /** El Id de un miembro, o COMPARTIDO (P-16). */
  deQuien: string;
  necesidad: string;
  fechaContratacion?: string;
  contrato?: string;
  fechaFinContrato?: string;
  plazoMinimo?: string;
  renovacionAutomatica?: boolean;
  penalizable?: boolean;
  condicionesCancelacion?: string;
  calculoPenalizacion?: string;
}

function elegir<T extends object>(valor: string | undefined, catalogo: T, falta: string): keyof T {
  if (!valor || !Object.hasOwn(catalogo, valor)) throw new ErrorSif(falta);
  return valor as keyof T;
}
function fechaOpcional(valor: string | undefined, campo: string): string | null {
  if (valor && !esFecha(valor)) throw new ErrorSif(`${campo} no es válida.`);
  return valor || null;
}

async function leer(db: Db, perfilId: string, d: DatosServicio, hoy: string) {
  const nombre = obligatorio(d.nombre, "el nombre del servicio", 60);
  const tipo = elegir(d.tipo, TIPOS_SERVICIO, "Elige el tipo de servicio.");
  const importeActual = leerMontoPositivo(d.importe, "el importe");
  const moneda = elegir(d.moneda, MONEDAS, "Elige en qué moneda se cobra.");
  if (!esFecha(d.fechaPago)) throw new ErrorSif("Escribe la fecha de un pago.");
  if (d.ultimoPago) exigirFechaPasada(d.fechaPago, hoy);
  const periodicidad = elegir(d.periodicidad, PERIODICIDADES, "Elige cada cuándo se paga.");
  const necesidad = elegir(d.necesidad, NECESIDADES, "Elige qué tan necesario es.");
  const tipoContrato = elegir(d.contrato || "Indeterminado", CONTRATOS, "Elige el tipo de contrato.");
  const [fechaContratacion, fechaFinContrato] = [fechaOpcional(d.fechaContratacion, "La fecha de contratación"), fechaOpcional(d.fechaFinContrato, "La fecha en que termina el contrato")];
  if (fechaContratacion && fechaFinContrato && fechaFinContrato < fechaContratacion) throw new ErrorSif("El contrato no puede terminar antes de empezar.");
  if (d.deQuien !== COMPARTIDO) {
    const [m] = esUuid(d.deQuien) ? await db.select({ estado: miembro.estado }).from(miembro).where(and(eq(miembro.perfilId, perfilId), eq(miembro.id, d.deQuien))) : [];
    if (m?.estado !== "Activo") throw new ErrorSif("Elige de quién es.");
  }
  if (d.categoriaId) {
    const [c] = esUuid(d.categoriaId) ? await db.select({ gasto: categoria.aplicaGasto }).from(categoria).where(and(eq(categoria.perfilId, perfilId), eq(categoria.id, d.categoriaId))) : [];
    if (!c?.gasto) throw new ErrorSif("Elige una categoría de gasto.");
  }
  const productoId = d.productoId ? (await leerProducto(db, perfilId, d.productoId, "Elige con qué se paga.")).id : null;
  const proveedorId = await resolverContraparte(db, perfilId, { ...d.proveedor, tipo: d.proveedor.tipo || "Empresa" });
  if (!proveedorId) throw new ErrorSif("Escribe a quién se le paga.");
  return {
    nombre, tipo, importeActual, moneda, fechaPago: d.fechaPago, fechaPagoHecha: d.ultimoPago ?? false, periodicidad, necesidad, tipoContrato, proveedorId, productoId, fechaContratacion, fechaFinContrato,
    categoriaId: d.categoriaId || null,
    metodoPago: d.metodoPago ? elegir(d.metodoPago, METODOS_PAGO, "Elige cómo se paga.") : null,
    ambitoPredeterminado: d.deQuien === COMPARTIDO ? ("Compartido" as const) : ("Individual" as const),
    miembroPredeterminadoId: d.deQuien === COMPARTIDO ? null : d.deQuien,
    plazoMinimo: opcional(d.plazoMinimo, "el plazo mínimo", 200),
    renovacionAutomatica: d.renovacionAutomatica ?? false,
    penalizable: d.penalizable ?? false,
    condicionesCancelacion: opcional(d.condicionesCancelacion, "las condiciones para cancelar", 1000),
    metodoCalculoPenalizacion: opcional(d.calculoPenalizacion, "cómo se calcula la penalización", 500),
  };
}

const suyo = (perfilId: string, id: string) => and(eq(servicio.perfilId, perfilId), eq(servicio.id, id));
async function obtener(db: Db, perfilId: string, id: string) {
  const [s] = esUuid(id) ? await db.select().from(servicio).where(suyo(perfilId, id)).for("update") : [];
  if (!s) throw new ErrorSif("Ese servicio no existe en tu perfil.");
  return s;
}

/** Gastos que se pueden ligar a un servicio: confirmados, sin servicio y sin corregir ni deshacer. */
const SIN_SERVICIO = (perfilId: string) => sql`${transaccion.perfilId} = ${perfilId} AND ${transaccion.estadoTransaccion} = 'Confirmada' AND ${transaccion.servicioId} IS NULL AND NOT ${transaccion.soloReferencia} AND ${PUEDE_CAMBIAR_SERVICIO}`;

export interface PosiblePago {
  id: string;
  fecha: string;
  monto: string;
  moneda: Moneda;
  contraparte: string | null;
  categoria: string | null;
  producto: string;
}

/** U-9: los gastos a una semana o menos de esa fecha que pudieron ser el pago. Primero los del mismo proveedor, luego los del mismo importe y los más cercanos. */
export async function posiblesPagos(db: Db, perfilId: string, fecha: string, proveedorId = "", importe = ""): Promise<PosiblePago[]> {
  if (!esFecha(fecha)) return [];
  const proveedor = esUuid(proveedorId) ? proveedorId : null;
  return [
    ...((await db.execute(sql`
      SELECT transaccion.id::text, transaccion.fecha_real::text AS fecha, transaccion.monto_real::text AS monto, transaccion.moneda, k.nombre AS contraparte, c.nombre AS categoria, ${nombreProducto(sql`v`)} AS producto
        FROM transaccion
        JOIN vw_producto_saldo v ON v.perfil_id = transaccion.perfil_id AND v.producto_id = transaccion.producto_origen_id
        LEFT JOIN contraparte k  ON k.perfil_id = transaccion.perfil_id AND k.id = transaccion.contraparte_id
        LEFT JOIN categoria c    ON c.perfil_id = transaccion.perfil_id AND c.id = transaccion.categoria_id
       WHERE ${SIN_SERVICIO(perfilId)} AND transaccion.fecha_real BETWEEN ${fecha}::date - 7 AND ${fecha}::date + 7
       ORDER BY transaccion.contraparte_id IS NOT DISTINCT FROM ${proveedor}::uuid AND ${proveedor}::uuid IS NOT NULL DESC,
                transaccion.monto_real IS NOT DISTINCT FROM ${montoONada(importe)}::numeric DESC, abs(transaccion.fecha_real - ${fecha}::date), transaccion.fecha_real DESC, transaccion.id
       LIMIT 8`)) as unknown as PosiblePago[]),
  ];
}

/** Liga el último pago, que ya estaba registrado. No cambia su monto, su fecha ni los saldos; solo hereda la necesidad (HU-05). */
async function ligarUltimoPago(db: Db, perfilId: string, servicioId: string, d: DatosServicio): Promise<void> {
  if (!d.ultimoPago || !d.pagoId) return;
  const [t] = esUuid(d.pagoId) ? await db.select({ id: transaccion.id }).from(transaccion).where(and(eq(transaccion.id, d.pagoId), SIN_SERVICIO(perfilId))).for("update") : [];
  if (!t) throw new ErrorSif("Ese gasto ya no se puede enlazar. Elige otro o guarda sin enlazar.");
  const vinculo = (await leerVinculo(db, perfilId, { servicioId, ocurrencia: d.fechaPago }))!;
  await db.update(transaccion).set(vinculo.fila).where(and(eq(transaccion.perfilId, perfilId), eq(transaccion.id, t.id)));
}

/** HU-01. */
export async function crearServicio(db: Db, perfilId: string, datos: DatosServicio, hoy: string): Promise<string> {
  const [s] = await db.insert(servicio).values({ ...(await leer(db, perfilId, datos, hoy)), perfilId }).returning({ id: servicio.id });
  await ligarUltimoPago(db, perfilId, s!.id, datos);
  return s!.id;
}

/** HU-02: los pagos ya planeados no cambian solos; se ofrece actualizarlos. */
export async function editarServicio(db: Db, perfilId: string, id: string, datos: DatosServicio, hoy: string): Promise<void> {
  const antes = await obtener(db, perfilId, id);
  const ultimoPago = datos.ultimoPago ?? (antes.fechaPagoHecha && antes.fechaPago === datos.fechaPago);
  await db.update(servicio).set(await leer(db, perfilId, { ...datos, ultimoPago }, hoy)).where(suyo(perfilId, id));
  // En los presupuestos abiertos, su renglón sigue sus fechas; el monto de cada mes lo decide la persona (EP-9).
  await db.execute(sql`
    UPDATE concepto_presupuestal c SET fecha_inicio = s.fecha_pago, periodicidad = s.periodicidad FROM servicio s, presupuesto p
     WHERE c.perfil_id = ${perfilId} AND c.servicio_id = ${id}::uuid AND s.perfil_id = c.perfil_id AND s.id = c.servicio_id
       AND p.perfil_id = c.perfil_id AND p.id = c.presupuesto_id AND p.estado = 'Abierto' AND p.periodo >= ${hoy.slice(0, 7)} AND (c.fecha_inicio, c.periodicidad) IS DISTINCT FROM (s.fecha_pago, s.periodicidad)`);
  await ligarUltimoPago(db, perfilId, id, datos);
}

const planeadosDe = (perfilId: string, id: string) => and(eq(transaccion.perfilId, perfilId), eq(transaccion.servicioId, id), eq(transaccion.estadoTransaccion, "Planeada"));

/** Su importe en la otra moneda, con el último tipo de cambio. null si no hay ninguno. */
async function estimado(db: Db, perfilId: string, importe: string, moneda: Moneda, hoy: string) {
  const tc = await tipoCambioEn(db, perfilId, hoy);
  return tc && estimarEnOtra(importe, moneda, tc.mxnPorUsd);
}
/** Lo que se espera de un pago según la moneda de su cuenta. Sin tipo de cambio, lo de la otra moneda queda en NULL y no se compara. */
const esperadoHoy = (columna: SQLWrapper, moneda: Moneda, importe: string, enOtra: string | null) => sql`CASE WHEN ${columna} = ${moneda}::moneda THEN ${importe}::numeric ELSE ${enOtra}::numeric END`;

/** HU-02: pone el importe de hoy en los pagos planeados; en los de otra moneda, su estimado. Un reparto por montos ya no sumaría, así que ese vuelve al de siempre. */
export async function actualizarPlaneados(db: Db, perfilId: string, id: string, hoy: string): Promise<number> {
  const s = await obtener(db, perfilId, id);
  const esperado = esperadoHoy(transaccion.moneda, s.moneda, s.importeActual, await estimado(db, perfilId, s.importeActual, s.moneda, hoy));
  const filas = await db.update(transaccion).set({ montoEsperado: esperado }).where(and(planeadosDe(perfilId, id), sql`${transaccion.montoEsperado} <> ${esperado}`)).returning({ id: transaccion.id });
  if (filas.length > 0)
    await db.delete(transaccionReparto).where(and(eq(transaccionReparto.perfilId, perfilId), inArray(transaccionReparto.transaccionId, filas.map((f) => f.id)), sql`${transaccionReparto.monto} IS NOT NULL`));
  return filas.length;
}

/** HU-03: conserva su historial. */
export async function darDeBaja(db: Db, perfilId: string, id: string, anularPlaneados: boolean): Promise<void> {
  const s = await obtener(db, perfilId, id);
  if (s.estado !== "Activo") throw new ErrorSif("Ese servicio ya está dado de baja.");
  await db.update(servicio).set({ estado: "Inactivo" }).where(suyo(perfilId, id));
  if (anularPlaneados) await db.update(transaccion).set({ estadoTransaccion: "Anulada" }).where(planeadosDe(perfilId, id));
}

/** HU-07: lo que se anuló no regresa. Si ya hay otro activo con su nombre, lo rechaza la base (RT-06). */
export async function reactivarServicio(db: Db, perfilId: string, id: string): Promise<void> {
  await obtener(db, perfilId, id);
  await db.update(servicio).set({ estado: "Activo" }).where(suyo(perfilId, id));
}

export interface ServicioListado {
  id: string;
  nombre: string;
  tipo: TipoServicio;
  estado: "Activo" | "Inactivo";
  proveedor: string;
  importe: string;
  moneda: Moneda;
  periodicidad: keyof typeof PERIODICIDADES;
  /** Importe × periodos por año ÷ 12 (X-2), en su moneda. */
  mensual: string;
  /** Su próximo pago: uno planeado o, si no hay, el que sigue. null si está dado de baja. */
  proxima: string | null;
  planeadoId: string | null;
  deQuien: string | null;
}

const MENSUAL = sql`(s.importe_actual * sif.periodos_por_anio(s.periodicidad) / 12)`;
const COLUMNAS = (hoy: string) => sql`
  s.id::text, s.nombre, s.tipo, s.estado, k.nombre AS proveedor, s.importe_actual::text AS importe, s.moneda, s.periodicidad, round(${MENSUAL}, 2)::text AS mensual,
  CASE WHEN s.estado = 'Activo' THEN COALESCE(x.fecha, (SELECT q.fecha FROM sif.proximos_pagos(s, ${hoy}::date, 1) q)) END::text AS proxima, x.id::text AS "planeadoId", m.nombre AS "deQuien"`;
const UNIONES = sql`
  JOIN contraparte k   ON k.perfil_id = s.perfil_id AND k.id = s.proveedor_id
  LEFT JOIN miembro m  ON m.perfil_id = s.perfil_id AND m.id = s.miembro_predeterminado_id
  LEFT JOIN LATERAL (SELECT t.id, t.fecha_esperada AS fecha FROM transaccion t
                      WHERE t.perfil_id = s.perfil_id AND t.servicio_id = s.id AND t.estado_transaccion = 'Planeada' ORDER BY t.fecha_esperada, t.id LIMIT 1) x ON true`;

export interface FiltroServicios {
  tipo?: string;
  /** "Inactivo" o "todos". Sin elegir, los activos (RT-06). */
  estado?: string;
  /** Un miembro, o COMPARTIDO. */
  deQuien?: string;
}

/** HU-05: por nombre, con el total mensual de los activos en MXN; si hay dólares y ningún tipo de cambio, uno por moneda. */
export async function listarServicios(db: Db, perfilId: string, hoy: string, f: FiltroServicios = {}) {
  const condiciones = [
    sql`s.perfil_id = ${perfilId}`,
    f.estado === "todos" ? undefined : sql`s.estado = ${f.estado === "Inactivo" ? "Inactivo" : "Activo"}`,
    f.tipo && Object.hasOwn(TIPOS_SERVICIO, f.tipo) ? sql`s.tipo = ${f.tipo}` : undefined,
    f.deQuien === COMPARTIDO ? sql`s.ambito_predeterminado = 'Compartido'` : f.deQuien && esUuid(f.deQuien) ? sql`s.miembro_predeterminado_id = ${f.deQuien}::uuid` : undefined,
  ].filter((c) => c !== undefined);
  const donde = sql.join(condiciones, sql` AND `);
  const servicios = (await db.execute(sql`SELECT ${COLUMNAS(hoy)} FROM servicio s ${UNIONES} WHERE ${donde} ORDER BY s.estado, sif.normalizar_nombre(s.nombre), s.id`)) as unknown as ServicioListado[];
  const hayDolares = servicios.some((s) => s.moneda === "USD" && s.estado === "Activo");
  const tipoCambio = hayDolares ? await tipoCambioEn(db, perfilId, hoy) : null;
  // Cada uno se redondea a 4 decimales antes de sumar (RT-04).
  const enPesos = tipoCambio ? sql`CASE s.moneda WHEN 'USD' THEN ${tipoCambio.mxnPorUsd}::numeric ELSE 1 END` : sql`1`;
  const totales = (await db.execute(sql`
    SELECT ${tipoCambio ? sql`'MXN'` : sql`s.moneda`} AS moneda, sum(round(${MENSUAL} * ${enPesos}, 4))::text AS mensual
      FROM servicio s
     WHERE ${donde} AND s.estado = 'Activo' GROUP BY 1 ORDER BY 1`)) as unknown as { moneda: Moneda; mensual: string }[];
  const [otros] = (await db.execute(sql`SELECT count(*) FILTER (WHERE estado = 'Inactivo')::int AS bajas FROM servicio WHERE perfil_id = ${perfilId}`)) as unknown as { bajas: number }[];
  return { servicios: [...servicios], totales: [...totales], tipoCambio, bajas: otros!.bajas };
}

export interface PagoServicio {
  id: string;
  estado: keyof typeof ESTADOS;
  fecha: string;
  monto: string;
  moneda: Moneda;
  /** La fecha del pago que representa; null en un cargo extra. */
  ocurrencia: string | null;
}

/** HU-04. */
export async function detalleServicio(db: Db, perfilId: string, id: string, hoy: string) {
  if (!esUuid(id)) return null;
  const [base] = (await db.execute(sql`
    SELECT ${COLUMNAS(hoy)}, kc.nombre AS categoria, ${sql`(SELECT ${nombreProducto(sql`v`)} FROM vw_producto_saldo v WHERE v.perfil_id = s.perfil_id AND v.producto_id = s.producto_id)`} AS producto,
           ARRAY(SELECT q.fecha::text FROM sif.proximos_pagos(s, ${hoy}::date, 1) q) AS "sinAnotar",
           EXISTS (SELECT 1 FROM transaccion t WHERE t.perfil_id = s.perfil_id AND t.servicio_id = s.id AND t.fecha_ocurrencia IS NOT NULL AND t.estado_transaccion <> 'Anulada') AS "conPagos"
      FROM servicio s ${UNIONES} LEFT JOIN categoria kc ON kc.perfil_id = s.perfil_id AND kc.id = s.categoria_id
     WHERE s.perfil_id = ${perfilId} AND s.id = ${id}::uuid`)) as unknown as (ServicioListado & { categoria: string | null; producto: string | null; /** El próximo pago sin anotar. */ sinAnotar: string[]; /** Ya tiene alguno de sus pagos, hecho o planeado. */ conPagos: boolean })[];
  if (!base) return null;
  const [fila] = await db.select().from(servicio).where(suyo(perfilId, id));
  // Lo que se deshizo por completo por un error no es un pago.
  const pagos = (await db.execute(sql`
    SELECT y.* FROM (
      SELECT t.id::text, t.estado_transaccion AS estado, COALESCE(t.fecha_real, t.fecha_esperada)::text AS fecha, t.moneda, t.fecha_ocurrencia::text AS ocurrencia,
             (COALESCE(t.monto_real, t.monto_esperado) - COALESCE((SELECT sum(r.monto_real) FROM transaccion r
               WHERE r.perfil_id = t.perfil_id AND r.transaccion_revertida_id = t.id AND r.estado_transaccion = 'Confirmada'), 0))::text AS monto
        FROM transaccion t
       WHERE t.perfil_id = ${perfilId} AND t.servicio_id = ${id}::uuid AND t.transaccion_revertida_id IS NULL AND t.estado_transaccion <> 'Anulada') y
     WHERE y.monto::numeric > 0 ORDER BY y.estado = 'Planeada' DESC, CASE WHEN y.estado = 'Planeada' THEN y.fecha END, y.fecha DESC, y.id LIMIT 24`)) as unknown as PagoServicio[];
  const enOtra = await estimado(db, perfilId, base.importe, base.moneda, hoy);
  const [otros] = (await db.execute(sql`
    SELECT count(*)::int AS n, COALESCE(bool_or(t.moneda <> ${base.moneda}::moneda), false) AS otra FROM transaccion t WHERE t.perfil_id = ${perfilId} AND t.servicio_id = ${id}::uuid AND t.estado_transaccion = 'Planeada' AND t.monto_esperado <> ${esperadoHoy(sql`t.moneda`, base.moneda, base.importe, enOtra)}`)) as unknown as { n: number; otra: boolean }[];
  return {
    ...base,
    fila: fila!,
    planeados: [...pagos].filter((p) => p.estado === "Planeada"),
    pagos: [...pagos].filter((p) => p.estado !== "Planeada"),
    /** Los planeados con un importe distinto del de hoy (HU-02). */
    desactualizados: otros!.n,
    /** Su importe en la otra moneda, si alguno de esos sale de una cuenta en ella. */
    equivale: otros!.otra && enOtra ? { importe: enOtra, moneda: base.moneda === "MXN" ? ("USD" as const) : ("MXN" as const) } : null,
  };
}
export type DetalleServicio = NonNullable<Awaited<ReturnType<typeof detalleServicio>>>;
