/** Los conceptos de un presupuesto (EP-9 HU-02 a HU-05). Su monto es el de cada fecha, en pesos (W-3). Solo cambian con el mes abierto (SIFV1). */
import { and, eq, sql } from "drizzle-orm";
import { categoria, conceptoPresupuestal, deuda, presupuesto, servicio, transaccion, transaccionReparto } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { esCero, estimarEnOtra, leerMonto, type Moneda } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { esFecha } from "@/lib/fechas";
import { esUuid, obligatorio } from "@/lib/texto";
import { PERIODICIDADES } from "@/modules/deudas/catalogos";
import { PRIORIDADES } from "@/modules/metas/catalogos";
import { tipoCambioEn } from "@/modules/productos/tipoCambio";
import { COMPARTIDO } from "@/modules/transacciones/catalogos";
import { leerMontoPositivo, leerPertenencia, leerProducto, registrarMovimiento, type NuevoMovimiento } from "@/modules/transacciones/movimientos";
import { finMes, inicioMes, MODALIDADES_DEUDA, MOVIMIENTO_DE, nombreMes, TIPOS_CONCEPTO, type TipoConcepto } from "./catalogos";

export interface DatosConcepto {
  tipo: string;
  /** Vacío: el del servicio o la deuda. */
  nombre?: string;
  /** El de cada vez, en pesos. Vacío: el del servicio, o lo que toca de la deuda. */
  monto?: string;
  /** De un gasto o un ingreso. */
  categoriaId?: string;
  /** Un miembro, o COMPARTIDO si es del hogar. */
  deQuien: string;
  periodicidad?: string;
  /** Su primera fecha. */
  fecha?: string;
  /** No se copia al mes siguiente. */
  soloEsteMes?: boolean;
  /** De dónde sale o, en un ingreso, a dónde llega. */
  productoId?: string;
  /** Ahorro: a dónde va. */
  destinoId?: string;
  servicioId?: string;
  deudaId?: string;
  modalidad?: string;
  prioridad?: string;
  obligatorio?: boolean;
}

type Presupuesto = typeof presupuesto.$inferSelect;
type Concepto = typeof conceptoPresupuestal.$inferSelect;

export async function obtenerPresupuesto(db: Db, perfilId: string, id: string): Promise<Presupuesto> {
  const [p] = esUuid(id) ? await db.select().from(presupuesto).where(and(eq(presupuesto.perfilId, perfilId), eq(presupuesto.id, id))).for("update") : [];
  if (!p) throw new ErrorSif("Ese presupuesto no existe en tu perfil.");
  return p;
}
const exigirAbierto = (p: Presupuesto) => {
  if (p.estado === "Cerrado") throw new ErrorSif(`El presupuesto de ${nombreMes(p.periodo)} está cerrado y ya no cambia. Si hace falta, reábrelo primero.`);
  return p;
};

const suyo = (perfilId: string, id: string) => and(eq(conceptoPresupuestal.perfilId, perfilId), eq(conceptoPresupuestal.id, id));
async function obtener(db: Db, perfilId: string, id: string): Promise<{ c: Concepto; p: Presupuesto }> {
  const [c] = esUuid(id) ? await db.select().from(conceptoPresupuestal).where(suyo(perfilId, id)) : [];
  if (!c) throw new ErrorSif("Ese renglón no existe en tu presupuesto.");
  return { c, p: exigirAbierto(await obtenerPresupuesto(db, perfilId, c.presupuestoId)) };
}

const categoriaBase = async (db: Db, perfilId: string, clave: string) => (await db.select({ id: categoria.id }).from(categoria).where(and(eq(categoria.perfilId, perfilId), eq(categoria.claveBase, clave))))[0]!.id;
const uno = async <T>(db: Db, q: ReturnType<typeof sql>) => ((await db.execute(q)) as unknown as T[])[0]!;

/** Lo que toca hoy de una deuda (PM-3 y D5), en pesos; null si aún no se sabe. */
export const montoDeDeuda = async (db: Db, perfilId: string, deudaId: string, modalidad: string, periodo: string) =>
  (await uno<{ m: string | null }>(db, sql`SELECT sif.monto_deuda(${perfilId}::uuid, ${deudaId}::uuid, ${modalidad}::modalidad_deuda, ${periodo})::text AS m`)).m;

async function leer(db: Db, perfilId: string, p: Presupuesto, d: DatosConcepto, id?: string) {
  if (!Object.hasOwn(TIPOS_CONCEPTO, d.tipo)) throw new ErrorSif("Elige qué vas a agregar.");
  const tipo = d.tipo as TipoConcepto;
  await leerPertenencia(db, perfilId, d.deQuien);
  let { nombre = "", categoriaId = "" } = d;
  let monto = d.monto?.trim() ? leerMonto(d.monto, "el monto") : null;
  let periodicidad = d.periodicidad || "Mensual";
  let fechaInicio = d.fecha || inicioMes(p.periodo);
  const extra: Partial<Concepto> = { servicioId: null, deudaId: null, modalidadDeuda: null, destinoProductoId: null };
  const repetido = async (columna: "servicioId" | "deudaId", valor: string) => {
    const otros = await db.select({ id: conceptoPresupuestal.id }).from(conceptoPresupuestal)
      .where(and(eq(conceptoPresupuestal.perfilId, perfilId), eq(conceptoPresupuestal.presupuestoId, p.id), eq(conceptoPresupuestal.estado, "Activo"), eq(conceptoPresupuestal[columna], valor)));
    if (otros.some((o) => o.id !== id)) throw new ErrorSif(`Ya está en el presupuesto de ${nombreMes(p.periodo)}. Cambia ese renglón.`);
  };

  if (tipo === "Servicio") {
    const [s] = d.servicioId && esUuid(d.servicioId) ? await db.select().from(servicio).where(and(eq(servicio.perfilId, perfilId), eq(servicio.id, d.servicioId))) : [];
    if (!s) throw new ErrorSif("Elige el servicio.");
    await repetido("servicioId", s.id);
    nombre ||= s.nombre;
    categoriaId = s.categoriaId ?? (await categoriaBase(db, perfilId, "servicios"));
    // Sus fechas son las del servicio.
    [periodicidad, fechaInicio] = [s.periodicidad, s.fechaPago];
    monto ??= (await uno<{ m: string | null }>(db, sql`SELECT sif.en_pesos(${perfilId}::uuid, ${s.importeActual}::numeric, ${s.moneda}::moneda, (now() AT TIME ZONE 'America/Mexico_City')::date)::text AS m`)).m;
    if (monto === null) throw new ErrorSif(`${s.nombre} se cobra en dólares. Escribe cuánto esperas pagar en pesos, o pon un tipo de cambio en Cuentas.`);
    extra.servicioId = s.id;
  } else if (tipo === "Deuda") {
    const [x] = d.deudaId && esUuid(d.deudaId) ? await db.select({ id: deuda.id, nombre: deuda.nombre, tipo: deuda.tipo }).from(deuda).where(and(eq(deuda.perfilId, perfilId), eq(deuda.id, d.deudaId))) : [];
    if (!x) throw new ErrorSif("Elige la deuda.");
    if (!d.modalidad || !Object.hasOwn(MODALIDADES_DEUDA, d.modalidad)) throw new ErrorSif("Elige cuánto piensas pagar.");
    if (d.modalidad === "PagoMinimo" && x.tipo !== "TarjetaCredito") throw new ErrorSif("Solo una tarjeta de crédito tiene pago mínimo. Elige otra cantidad.");
    await repetido("deudaId", x.id);
    nombre ||= x.nombre;
    categoriaId = await categoriaBase(db, perfilId, "deuda");
    if (d.modalidad !== "PagoObjetivo") {
      periodicidad = "Mensual";
      // Sin estado de cuenta todavía: en 0, y después se ofrece actualizarlo.
      monto = (await montoDeDeuda(db, perfilId, x.id, d.modalidad, p.periodo)) ?? "0";
    }
    Object.assign(extra, { deudaId: x.id, modalidadDeuda: d.modalidad });
  } else if (tipo === "AhorroProgramado") {
    const destino = d.destinoId ? await leerProducto(db, perfilId, d.destinoId, "Elige a dónde va el ahorro.") : null;
    if (destino && destino.id === d.productoId) throw new ErrorSif("El ahorro debe ir a una cuenta distinta de donde sale.");
    const { t } = await uno<{ t: string | null }>(db, sql`SELECT (SELECT tipo_producto FROM producto WHERE perfil_id = ${perfilId} AND id = ${destino?.id ?? null}::uuid) AS t`);
    if (t === "Deuda") throw new ErrorSif("Eso es el pago de una deuda. Elige ese tipo.");
    categoriaId = await categoriaBase(db, perfilId, t === "Inversion" ? "inversion" : "ahorro");
    extra.destinoProductoId = destino?.id ?? null;
  } else {
    const [c] = esUuid(categoriaId) ? await db.select().from(categoria).where(and(eq(categoria.perfilId, perfilId), eq(categoria.id, categoriaId))) : [];
    if (!c || !(tipo === "GastoOperativo" ? c.aplicaGasto : c.aplicaIngreso)) throw new ErrorSif("Elige la categoría.");
  }
  if (!(extra.modalidadDeuda && extra.modalidadDeuda !== "PagoObjetivo")) monto = leerMontoPositivo(monto ?? "", "el monto");

  if (!Object.hasOwn(PERIODICIDADES, periodicidad)) throw new ErrorSif("Elige cada cuándo.");
  if (!esFecha(fechaInicio)) throw new ErrorSif("La fecha no es válida.");
  const fechaFin = d.soloEsteMes ? finMes(p.periodo) : null;
  const { n } = await uno<{ n: number }>(db, sql`SELECT count(*)::int AS n FROM sif.ocurrencias_mes(${fechaInicio}::date, ${fechaFin}::date, ${periodicidad}::periodicidad, ${p.periodo})`);
  if (n === 0) throw new ErrorSif(tipo === "Servicio" ? `${nombre} no se paga en ${nombreMes(p.periodo)}.` : `Con esa fecha no toca ninguna vez en ${nombreMes(p.periodo)}.`);
  const productoId = d.productoId ? (await leerProducto(db, perfilId, d.productoId, "Elige la cuenta.")).id : null;
  return {
    ...extra, tipo, categoriaId, periodicidad: periodicidad as Concepto["periodicidad"], fechaInicio, fechaFin, montoEsperado: monto!, productoId,
    nombre: obligatorio(nombre, "el nombre", 60),
    miembroId: d.deQuien === COMPARTIDO ? null : d.deQuien,
    prioridad: d.prioridad && Object.hasOwn(PRIORIDADES, d.prioridad) ? d.prioridad : null,
    obligatorio: d.obligatorio ?? false,
  };
}

/** HU-02. */
export async function agregarConcepto(db: Db, perfilId: string, presupuestoId: string, datos: DatosConcepto): Promise<string> {
  const p = exigirAbierto(await obtenerPresupuesto(db, perfilId, presupuestoId));
  const [c] = await db.insert(conceptoPresupuestal).values({ ...(await leer(db, perfilId, p, datos)), perfilId, presupuestoId }).returning({ id: conceptoPresupuestal.id });
  return c!.id;
}

const exigirSinMeta = (c: Concepto) => {
  if (c.metaFinancieraId) throw new ErrorSif("Este renglón viene de una meta: cámbialo desde ella.");
};

/** HU-03: lo ya planeado no cambia solo; se ofrece actualizarlo. Su tipo no cambia. */
export async function editarConcepto(db: Db, perfilId: string, id: string, datos: DatosConcepto): Promise<void> {
  const { c, p } = await obtener(db, perfilId, id);
  exigirSinMeta(c);
  await db.update(conceptoPresupuestal).set(await leer(db, perfilId, p, { ...datos, tipo: c.tipo, servicioId: c.servicioId ?? "", deudaId: c.deudaId ?? "" }, id)).where(suyo(perfilId, id));
}

/** Lo planeado de un concepto `c` que sigue pendiente. El de un servicio se reconoce por su fecha (A-3). */
export const PLANEADAS_DE = sql`t.perfil_id = c.perfil_id AND t.estado_transaccion = 'Planeada'
  AND (t.concepto_presupuestal_id = c.id OR (t.servicio_id = c.servicio_id AND t.fecha_ocurrencia BETWEEN sif.inicio_mes(p.periodo) AND sif.fin_mes(p.periodo)))`;

/** HU-04: sin movimientos se borra; con ellos queda fuera del plan y, si se pide, se anula lo que estaba planeado. */
export async function quitarConcepto(db: Db, perfilId: string, id: string, anularPlaneados: boolean): Promise<"borrado" | "cancelado"> {
  const { c } = await obtener(db, perfilId, id);
  exigirSinMeta(c);
  if (anularPlaneados)
    await db.execute(sql`
      UPDATE transaccion x SET estado_transaccion = 'Anulada' WHERE x.perfil_id = ${perfilId} AND x.id IN (
        SELECT t.id FROM concepto_presupuestal c JOIN presupuesto p ON p.perfil_id = c.perfil_id AND p.id = c.presupuesto_id JOIN transaccion t ON ${PLANEADAS_DE} WHERE c.perfil_id = ${perfilId} AND c.id = ${id}::uuid)`);
  if ((await db.$count(transaccion, and(eq(transaccion.perfilId, perfilId), eq(transaccion.conceptoPresupuestalId, id)))) === 0) {
    await db.delete(conceptoPresupuestal).where(suyo(perfilId, id));
    return "borrado";
  }
  await db.update(conceptoPresupuestal).set({ estado: "Inactivo" }).where(suyo(perfilId, id));
  return "cancelado";
}

export async function recuperarConcepto(db: Db, perfilId: string, id: string): Promise<void> {
  const { c } = await obtener(db, perfilId, id);
  exigirSinMeta(c);
  await db.update(conceptoPresupuestal).set({ estado: "Activo" }).where(suyo(perfilId, id));
}

/** Lo que va en cada planeado según la moneda de su cuenta. null si falta un tipo de cambio. */
async function montoEn(db: Db, perfilId: string, monto: string, moneda: Moneda, hoy: string): Promise<string | null> {
  if (moneda === "MXN") return monto;
  const tc = await tipoCambioEn(db, perfilId, hoy);
  return tc && estimarEnOtra(monto, "MXN", tc.mxnPorUsd);
}

/** HU-02 y HU-03: el mínimo o el saldo de hoy en el renglón de una deuda, y el monto del renglón en lo planeado. */
export async function ponerAlCorriente(db: Db, perfilId: string, id: string, hoy: string): Promise<void> {
  const { c, p } = await obtener(db, perfilId, id);
  let monto = c.montoEsperado;
  if (c.deudaId && c.modalidadDeuda !== "PagoObjetivo") {
    monto = (await montoDeDeuda(db, perfilId, c.deudaId, c.modalidadDeuda!, p.periodo)) ?? monto;
    await db.update(conceptoPresupuestal).set({ montoEsperado: monto }).where(suyo(perfilId, id));
  }
  if (esCero(monto)) return;
  const dolares = await montoEn(db, perfilId, monto, "USD", hoy);
  // Un reparto por montos ya no sumaría: ese vuelve al de siempre.
  const filas = (await db.execute(sql`
    UPDATE transaccion x SET monto_esperado = y.nuevo
      FROM (SELECT t.id, CASE t.moneda WHEN 'MXN' THEN ${monto}::numeric ELSE ${dolares}::numeric END AS nuevo
              FROM concepto_presupuestal c JOIN presupuesto p ON p.perfil_id = c.perfil_id AND p.id = c.presupuesto_id JOIN transaccion t ON ${PLANEADAS_DE}
             WHERE c.perfil_id = ${perfilId} AND c.id = ${id}::uuid) y
     WHERE x.perfil_id = ${perfilId} AND x.id = y.id AND x.monto_esperado <> y.nuevo RETURNING x.id::text`)) as unknown as { id: string }[];
  for (const f of filas) await db.delete(transaccionReparto).where(and(eq(transaccionReparto.perfilId, perfilId), eq(transaccionReparto.transaccionId, f.id), sql`${transaccionReparto.monto} IS NOT NULL`));
}

export interface Generadas {
  anotados: number;
  /** De fechas que ya pasaron: no se anotan, se registran cuando se pagaron. */
  pasados: number;
  /** Renglones a los que les falta la cuenta. */
  sinCuenta: string[];
}

/** HU-05: un movimiento planeado por cada fecha del mes que falta por anotar (RT-05). Sin Id, de todo el presupuesto. */
export async function generarPlaneadas(db: Db, perfilId: string, presupuestoId: string, hoy: string, id?: string): Promise<Generadas> {
  const p = exigirAbierto(await obtenerPresupuesto(db, perfilId, presupuestoId));
  const conceptos = (await db.execute(sql`
    SELECT c.id::text, c.nombre, c.tipo, c.miembro_id::text AS "miembroId", c.monto_esperado::text AS monto, c.categoria_id::text AS "categoriaId", c.servicio_id::text AS "servicioId",
           c.meta_financiera_id::text AS "metaId", COALESCE(c.producto_id, s.producto_id)::text AS "productoId", COALESCE(c.deuda_id, c.destino_producto_id)::text AS "destinoId", q.moneda,
           ARRAY(SELECT o.fecha::text FROM sif.ocurrencias_mes(c.fecha_inicio, c.fecha_fin, c.periodicidad, p.periodo) o
                  WHERE NOT EXISTS (SELECT 1 FROM transaccion t WHERE t.perfil_id = c.perfil_id AND t.estado_transaccion <> 'Anulada' AND t.fecha_ocurrencia = o.fecha
                                       AND (t.concepto_presupuestal_id = c.id OR (t.servicio_id = c.servicio_id AND t.origen_ocurrencia = 'Servicio')))) AS fechas
      FROM concepto_presupuestal c
      JOIN presupuesto p   ON p.perfil_id = c.perfil_id AND p.id = c.presupuesto_id
      LEFT JOIN servicio s ON s.perfil_id = c.perfil_id AND s.id = c.servicio_id
      LEFT JOIN producto q ON q.perfil_id = c.perfil_id AND q.id = COALESCE(c.producto_id, s.producto_id)
     WHERE c.perfil_id = ${perfilId} AND c.presupuesto_id = ${p.id}::uuid AND c.estado = 'Activo' AND c.monto_esperado > 0 ${id ? sql`AND c.id = ${id}::uuid` : sql``}
     ORDER BY c.id`)) as unknown as { id: string; nombre: string; tipo: TipoConcepto; miembroId: string | null; monto: string; categoriaId: string; servicioId: string | null; metaId: string | null; productoId: string | null; destinoId: string | null; moneda: Moneda | null; fechas: string[] }[];
  const solo = (await db.execute(sql`SELECT min(id::text) AS id FROM miembro WHERE perfil_id = ${perfilId} AND estado = 'Activo' HAVING count(*) = 1`)) as unknown as { id: string }[];
  const r: Generadas = { anotados: 0, pasados: 0, sinCuenta: [] };
  for (const c of conceptos) {
    const fechas = c.fechas.filter((f) => f >= hoy);
    r.pasados += c.fechas.length - fechas.length;
    if (fechas.length === 0) continue;
    const tipo = MOVIMIENTO_DE[c.tipo];
    const monto = c.moneda && (await montoEn(db, perfilId, c.monto, c.moneda, hoy));
    if (!c.productoId || !monto || (tipo === "Transferencia" && !c.destinoId)) {
      r.sinCuenta.push(c.nombre);
      continue;
    }
    for (const fecha of fechas) {
      const datos: NuevoMovimiento = {
        tipo, planeado: true, fecha, monto, productoId: c.productoId, categoriaId: c.categoriaId, destinoId: c.destinoId ?? undefined,
        // Sin miembro nace Compartida; en un perfil de una persona, suya.
        deQuien: c.miembroId ?? solo[0]?.id ?? COMPARTIDO,
        ...(c.servicioId ? { servicio: { servicioId: c.servicioId, ocurrencia: fecha } } : { concepto: { conceptoId: c.id, ocurrencia: fecha } }),
        meta: c.metaId ? { metaId: c.metaId, sentido: "Aportacion" } : undefined,
      };
      await registrarMovimiento(db, perfilId, datos, hoy);
      r.anotados++;
    }
  }
  return r;
}
