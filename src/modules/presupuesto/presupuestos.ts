/**
 * El presupuesto de cada mes (EP-9): crearlo, ver lo planeado contra lo real, cerrarlo y reabrirlo. Lo esperado y lo real los calcula la
 * base (sif.esperado_concepto y sif.movimientos_presupuesto, 0024), en pesos.
 */
import { and, eq, sql } from "drizzle-orm";
import { conceptoPresupuestal, presupuesto, transaccion } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { aEntero, deEntero, type Moneda } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { esUuid } from "@/lib/texto";
import { ponerAlDia } from "@/modules/deudas/estadosCuenta";
import { agregarConcepto, obtenerPresupuesto, PLANEADAS_DE } from "./conceptos";
import { COMPARTIDO } from "@/modules/transacciones/catalogos";
import { nombreProducto } from "@/modules/transacciones/consultas";
import { esPeriodo, finMes, grupoDe, GRUPOS, inicioMes, nombreMes, sumarMeses, type Grupo, type TipoConcepto } from "./catalogos";

/** El último presupuesto antes de ese mes: de ahí se copia. */
export async function presupuestoAnterior(db: Db, perfilId: string, periodo: string): Promise<string | null> {
  const [p] = (await db.execute(sql`SELECT max(periodo) AS periodo FROM presupuesto WHERE perfil_id = ${perfilId} AND periodo < ${periodo}`)) as unknown as { periodo: string | null }[];
  return p!.periodo;
}

/** HU-01: vacío o con los conceptos activos del anterior. En los dos casos entran los de las metas (D2). */
export async function crearPresupuesto(db: Db, perfilId: string, periodo: string, copiar: boolean, hoy: string): Promise<string> {
  if (!esPeriodo(periodo)) throw new ErrorSif("Elige el mes del presupuesto.");
  if (periodo > sumarMeses(hoy.slice(0, 7), 12)) throw new ErrorSif("Ese mes está muy lejos. Puedes planear hasta un año adelante.");
  await ponerAlDia(db, perfilId, hoy);
  const anterior = copiar ? await presupuestoAnterior(db, perfilId, periodo) : null;
  if (copiar && !anterior) throw new ErrorSif("No hay un mes anterior de donde copiar.");
  const [p] = await db.insert(presupuesto).values({ perfilId, periodo }).returning({ id: presupuesto.id });
  if (anterior)
    // D5: Pago Objetivo conserva su monto; Liquidación y Pago Mínimo toman el de hoy. No pasa lo que era solo de ese mes, lo que no toca en
    // este, un servicio dado de baja ni una deuda archivada o que ya no se debe.
    await db.execute(sql`
      INSERT INTO concepto_presupuestal (perfil_id, presupuesto_id, nombre, tipo, categoria_id, miembro_id, monto_esperado, periodicidad, prioridad, obligatorio, meta_financiera_id, servicio_id,
                                         deuda_id, modalidad_deuda, fecha_inicio, fecha_fin, producto_id, destino_producto_id)
      SELECT c.perfil_id, ${p!.id}::uuid, c.nombre, c.tipo, c.categoria_id, c.miembro_id,
             CASE WHEN c.modalidad_deuda IN ('PagoMinimo', 'Liquidacion') THEN COALESCE(sif.monto_deuda(c.perfil_id, c.deuda_id, c.modalidad_deuda, ${periodo}), c.monto_esperado) ELSE c.monto_esperado END,
             COALESCE(s.periodicidad, c.periodicidad), c.prioridad, c.obligatorio, NULL, c.servicio_id, c.deuda_id, c.modalidad_deuda, COALESCE(s.fecha_pago, c.fecha_inicio), c.fecha_fin, c.producto_id, c.destino_producto_id
        FROM concepto_presupuestal c
        JOIN presupuesto a   ON a.perfil_id = c.perfil_id AND a.id = c.presupuesto_id AND a.periodo = ${anterior}
        LEFT JOIN servicio s ON s.perfil_id = c.perfil_id AND s.id = c.servicio_id
        LEFT JOIN producto d ON d.perfil_id = c.perfil_id AND d.id = c.deuda_id
        LEFT JOIN deuda x    ON x.perfil_id = c.perfil_id AND x.id = c.deuda_id
       WHERE c.perfil_id = ${perfilId} AND c.estado = 'Activo' AND c.meta_financiera_id IS NULL AND s.estado IS DISTINCT FROM 'Inactivo'
         AND (c.deuda_id IS NULL OR (d.estado <> 'Inactivo' AND (x.saldo_pendiente > 0 OR x.tipo = 'TarjetaCredito')))
         AND (c.fecha_fin IS NULL OR c.fecha_fin >= ${inicioMes(periodo)}::date)`);
  await db.execute(sql`SELECT sif.sincronizar_metas(${perfilId}::uuid, ${p!.id}::uuid)`);
  return p!.id;
}

export interface ServicioFuera {
  id: string;
  nombre: string;
  deQuien: string;
  productoId: string | null;
  importe: string;
  moneda: Moneda;
  sinCambio: boolean;
}

/** Los servicios activos que toca pagar ese mes y no están en su presupuesto. */
async function serviciosFuera(db: Db, perfilId: string, p: { id: string; periodo: string }) {
  return [
    ...((await db.execute(sql`
      SELECT s.id::text, s.nombre, COALESCE(s.miembro_predeterminado_id::text, ${COMPARTIDO}) AS "deQuien", s.producto_id::text AS "productoId", s.importe_actual::text AS importe, s.moneda,
             sif.en_pesos(s.perfil_id, s.importe_actual, s.moneda, ${inicioMes(p.periodo)}::date) IS NULL AS "sinCambio"
        FROM servicio s
       WHERE s.perfil_id = ${perfilId} AND s.estado = 'Activo' AND EXISTS (SELECT 1 FROM sif.ocurrencias_mes(s.fecha_pago, NULL, s.periodicidad, ${p.periodo}))
         AND NOT EXISTS (SELECT 1 FROM concepto_presupuestal c WHERE c.perfil_id = s.perfil_id AND c.presupuesto_id = ${p.id}::uuid AND c.servicio_id = s.id)
       ORDER BY sif.normalizar_nombre(s.nombre)`)) as unknown as ServicioFuera[]),
  ];
}

/** Agrega de una vez los servicios que faltan (W-8). Los que se cobran en dólares sin tipo de cambio se quedan fuera. */
export async function agregarServicios(db: Db, perfilId: string, id: string): Promise<{ agregados: number; fuera: string[] }> {
  const p = await obtenerPresupuesto(db, perfilId, id);
  const faltan = await serviciosFuera(db, perfilId, p);
  const listos = faltan.filter((s) => !s.sinCambio);
  for (const s of listos) await agregarConcepto(db, perfilId, id, { tipo: "Servicio", servicioId: s.id, deQuien: s.deQuien, productoId: s.productoId ?? undefined });
  return { agregados: listos.length, fuera: faltan.filter((s) => s.sinCambio).map((s) => s.nombre) };
}

export interface ConceptoVisto {
  id: string;
  nombre: string;
  tipo: TipoConcepto;
  activo: boolean;
  categoria: string;
  /** null: del hogar. */
  deQuien: string | null;
  miembroId: string | null;
  /** El de cada fecha, completo. */
  monto: string;
  periodicidad: string;
  /** Cuántas veces toca en el mes. */
  veces: number;
  /** Lo del mes y lo que va, en pesos. Con una persona elegida, su parte. */
  esperado: string;
  real: string;
  obligatorio: boolean;
  metaId: string | null;
  /** Lo que tocaría hoy de una deuda, si ya no es lo que dice el renglón (PM-07, CP-73). */
  montoHoy: string | null;
  /** Lo planeado que sigue pendiente, y cuánto tiene un monto que ya no es el del renglón. */
  planeados: number;
  distintos: number;
}

export interface Cuenta {
  esperado: string;
  real: string;
  /** De lo real, lo que no está en ningún renglón. */
  fuera: string;
}

const sumar = (montos: string[]) => deEntero(montos.reduce((s, m) => s + aEntero(m), 0n));

/** HU-06: el plan del mes contra lo que va, del hogar o la parte de una persona. null si ese mes no tiene presupuesto. */
export async function verPresupuesto(db: Db, perfilId: string, periodo: string, hoy: string, miembroId?: string) {
  const [p] = await db.select().from(presupuesto).where(and(eq(presupuesto.perfilId, perfilId), eq(presupuesto.periodo, periodo)));
  if (!p) return null;
  await ponerAlDia(db, perfilId, hoy);
  const quien = miembroId ?? null;
  const movimientos = [
    ...((await db.execute(sql`
      SELECT concepto_id::text AS "conceptoId", grupo, COALESCE(sum(en_pesos), 0)::numeric(19,4)::text AS total, count(*) FILTER (WHERE en_pesos IS NULL)::int AS "sinCambio"
        FROM sif.movimientos_presupuesto(${perfilId}::uuid, ${p.id}::uuid, ${quien}::uuid) GROUP BY 1, 2`)) as unknown as { conceptoId: string | null; grupo: Grupo; total: string; sinCambio: number }[]),
  ];
  const conceptos = [
    ...((await db.execute(sql`
      SELECT c.id::text, c.nombre, c.tipo, c.estado = 'Activo' AS activo, COALESCE(kp.nombre || ' › ', '') || k.nombre AS categoria, m.nombre AS "deQuien", c.miembro_id::text AS "miembroId", c.monto_esperado::text AS monto,
             c.periodicidad, (SELECT count(*)::int FROM sif.ocurrencias_mes(c.fecha_inicio, c.fecha_fin, c.periodicidad, p.periodo)) AS veces, c.obligatorio, c.meta_financiera_id::text AS "metaId",
             round(sif.esperado_concepto(c) * CASE WHEN ${quien}::uuid IS NULL OR c.miembro_id = ${quien}::uuid THEN 1 WHEN c.miembro_id IS NOT NULL THEN 0 ELSE sif.porcentaje_hogar(c.perfil_id, ${quien}::uuid) / 100 END, 4)::text AS esperado,
             CASE WHEN p.estado = 'Abierto' AND c.estado = 'Activo' AND h.hoy <> c.monto_esperado THEN h.hoy::text END AS "montoHoy",
             (SELECT count(*)::int FROM transaccion t WHERE ${PLANEADAS_DE}) AS planeados,
             (SELECT count(*)::int FROM transaccion t WHERE ${PLANEADAS_DE} AND c.estado = 'Activo' AND t.moneda = 'MXN' AND c.monto_esperado > 0 AND t.monto_esperado <> c.monto_esperado) AS distintos
        FROM concepto_presupuestal c
        JOIN presupuesto p     ON p.perfil_id = c.perfil_id AND p.id = c.presupuesto_id
        JOIN categoria k       ON k.perfil_id = c.perfil_id AND k.id = c.categoria_id
        LEFT JOIN categoria kp ON kp.perfil_id = k.perfil_id AND kp.id = k.categoria_padre_id
        LEFT JOIN miembro m    ON m.perfil_id = c.perfil_id AND m.id = c.miembro_id
        LEFT JOIN LATERAL (SELECT sif.monto_deuda(c.perfil_id, c.deuda_id, c.modalidad_deuda, p.periodo) AS hoy) h ON c.modalidad_deuda IN ('PagoMinimo', 'Liquidacion')
       WHERE c.perfil_id = ${perfilId} AND c.presupuesto_id = ${p.id}::uuid
       ORDER BY c.estado, c.obligatorio DESC, sif.normalizar_nombre(c.nombre), c.id`)) as unknown as Omit<ConceptoVisto, "real">[]),
  ].map((c): ConceptoVisto => ({ ...c, real: sumar(movimientos.filter((m) => m.conceptoId === c.id).map((m) => m.total)) }));
  const cuentas = Object.fromEntries(
    (Object.keys(GRUPOS) as Grupo[]).map((g): [Grupo, Cuenta] => [
      g,
      {
        esperado: sumar(conceptos.filter((c) => grupoDe(c.tipo) === g).map((c) => c.esperado)),
        real: sumar(movimientos.filter((m) => m.grupo === g).map((m) => m.total)),
        fuera: sumar(movimientos.filter((m) => m.grupo === g && m.conceptoId === null).map((m) => m.total)),
      },
    ]),
  ) as Record<Grupo, Cuenta>;
  const queda = (de: "esperado" | "real") => deEntero(aEntero(cuentas.Ingreso[de]) - aEntero(cuentas.Gasto[de]) - aEntero(cuentas.Deuda[de]) - aEntero(cuentas.Ahorro[de]));
  return {
    id: p.id,
    periodo,
    estado: p.estado,
    // De otra persona, lo que no le toca no se muestra.
    conceptos: conceptos.filter((c) => !miembroId || !c.miembroId || c.miembroId === miembroId),
    cuentas,
    /** Ingresos − gastos − pagos de deudas − ahorro (W-5). */
    disponible: { esperado: queda("esperado"), real: queda("real") },
    /** Movimientos en dólares que no se pudieron sumar. */
    sinCambio: movimientos.reduce((s, m) => s + m.sinCambio, 0),
    serviciosFuera: p.estado === "Abierto" ? await serviciosFuera(db, perfilId, p) : [],
    /** Ya terminó y sigue abierto. */
    porCerrar: p.estado === "Abierto" && hoy > finMes(periodo),
    reabrible: p.estado === "Cerrado" && (await db.$count(presupuesto, and(eq(presupuesto.perfilId, perfilId), eq(presupuesto.estado, "Cerrado"), sql`${presupuesto.periodo} > ${periodo}`))) === 0,
  };
}
export type PresupuestoVisto = NonNullable<Awaited<ReturnType<typeof verPresupuesto>>>;

export interface MovimientoDelPlan {
  id: string;
  fecha: string;
  nombre: string;
  planeado: boolean;
  monto: string;
  moneda: Moneda;
}

/** Los movimientos de un concepto, o los que no están en ninguno de un grupo. Con una persona elegida, su parte. */
export async function movimientosDelPlan(db: Db, perfilId: string, presupuestoId: string, de: { conceptoId: string } | { fuera: Grupo }, miembroId?: string): Promise<MovimientoDelPlan[]> {
  const nombre = sql`COALESCE(k.nombre, NULLIF(t.notas, ''), c.nombre, '')`;
  const uniones = sql`LEFT JOIN contraparte k ON k.perfil_id = t.perfil_id AND k.id = t.contraparte_id LEFT JOIN categoria c ON c.perfil_id = t.perfil_id AND c.id = t.categoria_id`;
  const hechos = (await db.execute(sql`
    SELECT x.transaccion_id::text AS id, x.fecha::text, ${nombre} AS nombre, false AS planeado, x.monto::text, x.moneda
      FROM sif.movimientos_presupuesto(${perfilId}::uuid, ${presupuestoId}::uuid, ${miembroId ?? null}::uuid) x JOIN transaccion t ON t.perfil_id = ${perfilId} AND t.id = x.transaccion_id ${uniones}
     WHERE ${"conceptoId" in de ? sql`x.concepto_id = ${de.conceptoId}::uuid` : sql`x.concepto_id IS NULL AND x.grupo = ${de.fuera}`}
     ORDER BY x.fecha DESC, t.fecha_registro DESC`)) as unknown as MovimientoDelPlan[];
  return [...hechos];
}

/** Un concepto con lo suyo, para verlo y editarlo. */
export async function verConcepto(db: Db, perfilId: string, id: string, hoy: string) {
  if (!esUuid(id)) return null;
  const [base] = (await db.execute(sql`
    SELECT p.periodo, (SELECT nombre FROM meta_financiera g WHERE g.perfil_id = c.perfil_id AND g.id = c.meta_financiera_id) AS meta, (SELECT ${nombreProducto(sql`v`)} FROM vw_producto_saldo v WHERE v.perfil_id = c.perfil_id AND v.producto_id = c.producto_id) AS cuenta,
           ARRAY(SELECT o.fecha::text FROM sif.ocurrencias_mes(c.fecha_inicio, c.fecha_fin, c.periodicidad, p.periodo) o
                  WHERE o.fecha >= ${hoy}::date AND NOT EXISTS (SELECT 1 FROM transaccion t WHERE t.perfil_id = c.perfil_id AND t.estado_transaccion <> 'Anulada' AND t.fecha_ocurrencia = o.fecha
                                       AND (t.concepto_presupuestal_id = c.id OR (t.servicio_id = c.servicio_id AND t.origen_ocurrencia = 'Servicio')))) AS "sinAnotar",
           ARRAY(SELECT o.fecha::text FROM sif.ocurrencias_mes(c.fecha_inicio, c.fecha_fin, c.periodicidad, p.periodo) o) AS fechas
      FROM concepto_presupuestal c JOIN presupuesto p ON p.perfil_id = c.perfil_id AND p.id = c.presupuesto_id WHERE c.perfil_id = ${perfilId} AND c.id = ${id}::uuid`)) as unknown as { periodo: string; meta: string | null; cuenta: string | null; sinAnotar: string[]; fechas: string[] }[];
  if (!base) return null;
  const visto = (await verPresupuesto(db, perfilId, base.periodo, hoy))!;
  const [fila] = await db.select().from(conceptoPresupuestal).where(and(eq(conceptoPresupuestal.perfilId, perfilId), eq(conceptoPresupuestal.id, id)));
  const planeados = (await db.execute(sql`
    SELECT t.id::text, t.fecha_esperada::text AS fecha, '' AS nombre, true AS planeado, t.monto_esperado::text AS monto, t.moneda
      FROM concepto_presupuestal c JOIN presupuesto p ON p.perfil_id = c.perfil_id AND p.id = c.presupuesto_id JOIN transaccion t ON ${PLANEADAS_DE}
     WHERE c.perfil_id = ${perfilId} AND c.id = ${id}::uuid ORDER BY t.fecha_esperada, t.id`)) as unknown as MovimientoDelPlan[];
  return {
    ...base,
    ...visto.conceptos.find((c) => c.id === id)!,
    presupuestoId: visto.id,
    abierto: visto.estado === "Abierto",
    fila: fila!,
    planeadas: [...planeados],
    hechos: await movimientosDelPlan(db, perfilId, visto.id, { conceptoId: id }),
  };
}
export type ConceptoDetalle = NonNullable<Awaited<ReturnType<typeof verConcepto>>>;

export interface Pendiente {
  id: string;
  nombre: string;
  tipo: string;
  fecha: string;
  monto: string;
  moneda: Moneda;
}

const PENDIENTES = (perfilId: string, p: { id: string; periodo: string }) => sql`t.perfil_id = ${perfilId} AND t.estado_transaccion = 'Planeada'
  AND (t.fecha_esperada BETWEEN ${inicioMes(p.periodo)}::date AND ${finMes(p.periodo)}::date
       OR t.concepto_presupuestal_id IN (SELECT x.id FROM concepto_presupuestal x WHERE x.perfil_id = ${perfilId} AND x.presupuesto_id = ${p.id}::uuid))`;

/** HU-07: lo planeado del mes que no pasó. */
export async function pendientesDelMes(db: Db, perfilId: string, periodo: string): Promise<{ id: string; pendientes: Pendiente[] } | null> {
  const [p] = await db.select().from(presupuesto).where(and(eq(presupuesto.perfilId, perfilId), eq(presupuesto.periodo, periodo), eq(presupuesto.estado, "Abierto")));
  if (!p) return null;
  const filas = (await db.execute(sql`
    SELECT t.id::text, COALESCE(s.nombre, g.nombre, c.nombre, k.nombre, q.nombre) AS nombre, t.tipo, t.fecha_esperada::text AS fecha, t.monto_esperado::text AS monto, t.moneda
      FROM transaccion t
      LEFT JOIN servicio s              ON s.perfil_id = t.perfil_id AND s.id = t.servicio_id
      LEFT JOIN meta_financiera g       ON g.perfil_id = t.perfil_id AND g.id = t.meta_financiera_id
      LEFT JOIN concepto_presupuestal c ON c.perfil_id = t.perfil_id AND c.id = t.concepto_presupuestal_id
      LEFT JOIN contraparte k           ON k.perfil_id = t.perfil_id AND k.id = t.contraparte_id
      LEFT JOIN categoria q             ON q.perfil_id = t.perfil_id AND q.id = t.categoria_id
     WHERE ${PENDIENTES(perfilId, p)} ORDER BY t.fecha_esperada, t.id`)) as unknown as Pendiente[];
  return { id: p.id, pendientes: [...filas] };
}

/** El renglón del mes siguiente donde sigue lo que se pasa: el mismo o, si no está, una copia que no vuelve a tocar (W-4). */
async function conceptoSiguiente(db: Db, perfilId: string, conceptoId: string, siguienteId: string): Promise<string> {
  const [igual] = (await db.execute(sql`
    SELECT n.id::text FROM concepto_presupuestal c JOIN concepto_presupuestal n ON n.perfil_id = c.perfil_id AND n.presupuesto_id = ${siguienteId}::uuid AND n.estado = 'Activo' AND n.tipo = c.tipo
     WHERE c.perfil_id = ${perfilId} AND c.id = ${conceptoId}::uuid
       AND CASE WHEN c.meta_financiera_id IS NOT NULL THEN n.meta_financiera_id = c.meta_financiera_id WHEN c.deuda_id IS NOT NULL THEN n.deuda_id = c.deuda_id
                ELSE n.meta_financiera_id IS NULL AND sif.normalizar_nombre(n.nombre) = sif.normalizar_nombre(c.nombre) AND n.miembro_id IS NOT DISTINCT FROM c.miembro_id END
     ORDER BY n.id LIMIT 1`)) as unknown as { id: string }[];
  if (igual) return igual.id;
  const [copia] = (await db.execute(sql`
    INSERT INTO concepto_presupuestal (perfil_id, presupuesto_id, nombre, tipo, categoria_id, miembro_id, monto_esperado, periodicidad, prioridad, obligatorio, deuda_id, modalidad_deuda, fecha_inicio, fecha_fin, producto_id, destino_producto_id)
    SELECT c.perfil_id, ${siguienteId}::uuid, c.nombre, c.tipo, c.categoria_id, c.miembro_id, c.monto_esperado, c.periodicidad, c.prioridad, c.obligatorio, c.deuda_id, c.modalidad_deuda,
           least(c.fecha_inicio, sif.fin_mes(p.periodo)), sif.fin_mes(p.periodo), c.producto_id, c.destino_producto_id
      FROM concepto_presupuestal c JOIN presupuesto p ON p.perfil_id = c.perfil_id AND p.id = c.presupuesto_id WHERE c.perfil_id = ${perfilId} AND c.id = ${conceptoId}::uuid RETURNING id::text`)) as unknown as { id: string }[];
  return copia!.id;
}

/** HU-07: cada pendiente se anula o se pasa al mes siguiente; si ese mes aún no tiene presupuesto, se crea copiando este. */
export async function cerrarPresupuesto(db: Db, perfilId: string, periodo: string, decisiones: Record<string, string>, hoy: string): Promise<void> {
  const mes = await pendientesDelMes(db, perfilId, periodo);
  if (!mes) throw new ErrorSif("Ese mes no tiene un presupuesto abierto.");
  await obtenerPresupuesto(db, perfilId, mes.id);
  if (hoy <= finMes(periodo)) throw new ErrorSif(`${nombreMes(periodo)} todavía no termina.`.replace(/^./, (x) => x.toUpperCase()));
  if (mes.pendientes.some((x) => decisiones[x.id] !== "anular" && decisiones[x.id] !== "mover")) throw new ErrorSif("Elige qué pasa con cada movimiento planeado.");
  const mover = mes.pendientes.filter((x) => decisiones[x.id] === "mover");
  for (const x of mes.pendientes.filter((y) => decisiones[y.id] === "anular")) await db.update(transaccion).set({ estadoTransaccion: "Anulada" }).where(and(eq(transaccion.perfilId, perfilId), eq(transaccion.id, x.id)));
  if (mover.length > 0) {
    const siguiente = sumarMeses(periodo, 1);
    const [n] = await db.select().from(presupuesto).where(and(eq(presupuesto.perfilId, perfilId), eq(presupuesto.periodo, siguiente)));
    if (n?.estado === "Cerrado") throw new ErrorSif(`El presupuesto de ${nombreMes(siguiente)} ya está cerrado: anula lo pendiente, o reábrelo primero.`);
    const siguienteId = n?.id ?? (await crearPresupuesto(db, perfilId, siguiente, true, hoy));
    const fecha = hoy > inicioMes(siguiente) ? hoy : inicioMes(siguiente);
    for (const x of mover) {
      const delMovimiento = and(eq(transaccion.perfilId, perfilId), eq(transaccion.id, x.id));
      const [t] = await db.select({ conceptoId: transaccion.conceptoPresupuestalId }).from(transaccion).where(delMovimiento);
      // Su ocurrencia se conserva: sigue siendo el de aquella fecha, y no se genera otra vez (RT-05).
      await db.update(transaccion).set({ fechaEsperada: fecha, ...(t!.conceptoId && { conceptoPresupuestalId: await conceptoSiguiente(db, perfilId, t!.conceptoId, siguienteId) }) }).where(delMovimiento);
    }
  }
  await db.update(presupuesto).set({ estado: "Cerrado" }).where(eq(presupuesto.id, mes.id));
}

/** HU-08: solo el cerrado más reciente (SIFV3); queda en la bitácora. */
export async function reabrirPresupuesto(db: Db, perfilId: string, id: string): Promise<void> {
  const p = await obtenerPresupuesto(db, perfilId, id);
  if (p.estado === "Abierto") throw new ErrorSif("Ese presupuesto ya está abierto.");
  await db.update(presupuesto).set({ estado: "Abierto" }).where(eq(presupuesto.id, id));
}
