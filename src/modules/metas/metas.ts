/**
 * Metas financieras (EP-8). Su acumulado solo lo mueven los movimientos ligados a ella (P-05), y lo mueve la base. Con una aportación
 * programada, su concepto entra al presupuesto abierto del mes y de los que siguen (D2, sif.sincronizar_metas).
 */
import { and, eq, sql } from "drizzle-orm";
import { deuda, metaFinanciera } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { esCero, type Moneda } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { esFecha } from "@/lib/fechas";
import { esUuid, obligatorio, opcional } from "@/lib/texto";
import { PERIODICIDADES } from "@/modules/deudas/catalogos";
import { COMPARTIDO } from "@/modules/transacciones/catalogos";
import { nombreProducto } from "@/modules/transacciones/consultas";
import { leerMontoPositivo, leerPertenencia, leerProducto } from "@/modules/transacciones/movimientos";
import { ESTADOS_META, ESTRATEGIAS, FUENTES, PRIORIDADES, type EstadoMeta, type Sentido } from "./catalogos";

export interface DatosMeta {
  nombre: string;
  descripcion?: string;
  /** Un miembro, o COMPARTIDO si es del hogar. */
  deQuien: string;
  objetivo: string;
  fechaObjetivo?: string;
  prioridad: string;
  fuente?: string;
  /** Dónde se junta: una cuenta, un apartado, una inversión o nada. */
  destinoId?: string;
  estrategia: string;
  /** Programada. */
  aportacion?: string;
  periodicidad?: string;
  inicio?: string;
  fin?: string;
  origenId?: string;
  /** Libre. */
  sugerido?: string;
  /** Al crearla: todavía no empieza. */
  despues?: boolean;
}

function elegir<T extends object>(valor: string | undefined, catalogo: T, falta: string): keyof T {
  if (!valor || !Object.hasOwn(catalogo, valor)) throw new ErrorSif(falta);
  return valor as keyof T;
}

async function leer(db: Db, perfilId: string, d: DatosMeta) {
  const programada = elegir(d.estrategia, ESTRATEGIAS, "Elige cómo vas a ahorrar.") === "Programada";
  await leerPertenencia(db, perfilId, d.deQuien);
  if (d.fechaObjetivo && !esFecha(d.fechaObjetivo)) throw new ErrorSif("La fecha en que quieres lograrla no es válida.");
  if (programada && !esFecha(d.inicio ?? "")) throw new ErrorSif("Escribe la fecha de la primera aportación.");
  if (programada && d.fin && !esFecha(d.fin)) throw new ErrorSif("La fecha de la última aportación no es válida.");
  if (programada && d.fin && d.fin < d.inicio!) throw new ErrorSif("La última aportación no puede ser antes que la primera.");
  const destinoProductoId = d.destinoId ? (await leerProducto(db, perfilId, d.destinoId, "Elige dónde se junta el dinero.")).id : null;
  if (destinoProductoId && (await db.$count(deuda, and(eq(deuda.perfilId, perfilId), eq(deuda.id, destinoProductoId)))) > 0) throw new ErrorSif("El dinero de una meta se junta en una cuenta, un apartado o una inversión, no en una deuda.");
  const origenProductoId = programada && d.origenId ? (await leerProducto(db, perfilId, d.origenId, "Elige de dónde sale cada aportación.")).id : null;
  if (origenProductoId && origenProductoId === destinoProductoId) throw new ErrorSif("Cada aportación debe salir de una cuenta distinta a donde se junta.");
  return {
    nombre: obligatorio(d.nombre, "el nombre de la meta", 60),
    descripcion: opcional(d.descripcion, "la descripción", 500),
    miembroId: d.deQuien === COMPARTIDO ? null : d.deQuien,
    montoObjetivo: leerMontoPositivo(d.objetivo, "cuánto quieres juntar"),
    fechaObjetivo: d.fechaObjetivo || null,
    prioridad: elegir(d.prioridad || "Media", PRIORIDADES, "Elige la prioridad."),
    fuenteFinanciamiento: elegir(d.fuente || "Cualquiera", FUENTES, "Elige de dónde va a salir el dinero."),
    destinoProductoId,
    origenProductoId,
    estrategiaAportacion: programada ? ("Programada" as const) : ("Libre" as const),
    montoPorAportacion: programada ? leerMontoPositivo(d.aportacion ?? "", "cuánto vas a aportar") : null,
    periodicidadAportacion: programada ? elegir(d.periodicidad, PERIODICIDADES, "Elige cada cuándo vas a aportar.") : null,
    fechaInicioAportacion: programada ? d.inicio! : null,
    fechaFinAportacion: programada ? d.fin || null : null,
    montoSugerido: !programada && d.sugerido?.trim() ? leerMontoPositivo(d.sugerido, "cuánto te gustaría aportar") : null,
  };
}

const suya = (perfilId: string, id: string) => and(eq(metaFinanciera.perfilId, perfilId), eq(metaFinanciera.id, id));
async function obtener(db: Db, perfilId: string, id: string) {
  const [m] = esUuid(id) ? await db.select().from(metaFinanciera).where(suya(perfilId, id)).for("update") : [];
  if (!m) throw new ErrorSif("Esa meta no existe en tu perfil.");
  return m;
}

/** HU-03, HU-04 y HU-06: su concepto en los presupuestos abiertos, desde el mes en curso. */
async function sincronizar(db: Db, perfilId: string, id: string, hoy: string) {
  await db.execute(sql`
    SELECT sif.sincronizar_metas(p.perfil_id, p.id, ${id}::uuid) FROM presupuesto p
     WHERE p.perfil_id = ${perfilId} AND p.estado = 'Abierto' AND p.periodo >= ${hoy.slice(0, 7)}`);
}

/** HU-01, con su estrategia (HU-03 y HU-04). */
export async function crearMeta(db: Db, perfilId: string, datos: DatosMeta, hoy: string): Promise<string> {
  const [m] = await db.insert(metaFinanciera).values({ ...(await leer(db, perfilId, datos)), perfilId, estado: datos.despues ? "Planeada" : "Activa", fechaCreacion: hoy }).returning({ id: metaFinanciera.id });
  await sincronizar(db, perfilId, m!.id, hoy);
  return m!.id;
}

/** HU-02 a HU-04. Lo ya ahorrado no cambia. */
export async function editarMeta(db: Db, perfilId: string, id: string, datos: DatosMeta, hoy: string): Promise<void> {
  await obtener(db, perfilId, id);
  await db.update(metaFinanciera).set(await leer(db, perfilId, datos)).where(suya(perfilId, id));
  await sincronizar(db, perfilId, id, hoy);
}

/** A qué puede pasar cada estado. */
export const CAMBIOS: Record<EstadoMeta, EstadoMeta[]> = {
  Planeada: ["Activa", "Cancelada"],
  Activa: ["Cumplida", "Pausada", "Cancelada"],
  Pausada: ["Activa", "Cumplida", "Cancelada"],
  Cumplida: ["Activa"],
  Cancelada: ["Activa"],
};

/** HU-06 y HU-07. Lo acumulado se conserva. */
export async function cambiarEstadoMeta(db: Db, perfilId: string, id: string, a: EstadoMeta, hoy: string, anularPlaneados = false): Promise<void> {
  const m = await obtener(db, perfilId, id);
  if (!CAMBIOS[m.estado].includes(a)) throw new ErrorSif(`Esa meta está en “${ESTADOS_META[m.estado]}” y no puede pasar a “${ESTADOS_META[a] ?? a}”.`);
  // montoFaltante lo calcula la base: 0 si ya se alcanzó.
  if (a === "Cumplida" && !esCero(m.montoFaltante ?? "0")) throw new ErrorSif("Aún no llega a lo que querías juntar.");
  await db.update(metaFinanciera).set({ estado: a }).where(suya(perfilId, id));
  await sincronizar(db, perfilId, id, hoy);
  if (anularPlaneados && a !== "Activa")
    await db.execute(sql`UPDATE transaccion SET estado_transaccion = 'Anulada' WHERE perfil_id = ${perfilId} AND meta_financiera_id = ${id}::uuid AND estado_transaccion = 'Planeada'`);
}

export interface MetaListada {
  id: string;
  nombre: string;
  estado: EstadoMeta;
  prioridad: keyof typeof PRIORIDADES;
  moneda: Moneda;
  objetivo: string;
  acumulado: string;
  faltante: string;
  excedente: string;
  /** Con dos decimales: "25.00". */
  avance: string;
  fechaObjetivo: string | null;
  deQuien: string | null;
  destino: string | null;
  /** Llegó al objetivo y falta decirlo (HU-07). */
  alcanzada: boolean;
  /** Se marcó como cumplida y una reversión la dejó abajo. */
  yaNoAlcanza: boolean;
}

const COLUMNAS = sql`
  g.id::text, g.nombre, g.estado, g.prioridad, g.moneda, g.monto_objetivo::text AS objetivo, g.monto_acumulado::text AS acumulado, g.monto_faltante::text AS faltante,
  g.monto_excedente::text AS excedente, g.porcentaje_avance::text AS avance, g.fecha_objetivo::text AS "fechaObjetivo", m.nombre AS "deQuien",
  (SELECT ${nombreProducto(sql`v`)} FROM vw_producto_saldo v WHERE v.perfil_id = g.perfil_id AND v.producto_id = g.destino_producto_id) AS destino,
  g.estado IN ('Activa', 'Pausada') AND g.monto_faltante = 0 AS alcanzada, g.estado = 'Cumplida' AND g.monto_faltante > 0 AS "yaNoAlcanza"`;
const UNIONES = sql`LEFT JOIN miembro m ON m.perfil_id = g.perfil_id AND m.id = g.miembro_id`;

export interface FiltroMetas {
  /** Sin elegir, las que siguen en curso. */
  estado?: string;
  prioridad?: string;
  /** Un miembro, o COMPARTIDO para las del hogar. */
  deQuien?: string;
}

/** HU-08: primero las de mayor prioridad, y de esas las que vencen antes. */
export async function listarMetas(db: Db, perfilId: string, f: FiltroMetas = {}): Promise<{ metas: MetaListada[]; total: number }> {
  const condiciones = [
    sql`g.perfil_id = ${perfilId}`,
    f.estado === "todas" ? undefined : f.estado && Object.hasOwn(ESTADOS_META, f.estado) ? sql`g.estado = ${f.estado}` : sql`g.estado IN ('Planeada', 'Activa', 'Pausada')`,
    f.prioridad && Object.hasOwn(PRIORIDADES, f.prioridad) ? sql`g.prioridad = ${f.prioridad}` : undefined,
    f.deQuien === COMPARTIDO ? sql`g.miembro_id IS NULL` : f.deQuien && esUuid(f.deQuien) ? sql`g.miembro_id = ${f.deQuien}::uuid` : undefined,
  ].filter((c) => c !== undefined);
  const metas = (await db.execute(sql`
    SELECT ${COLUMNAS} FROM meta_financiera g ${UNIONES} WHERE ${sql.join(condiciones, sql` AND `)}
     ORDER BY g.estado, g.prioridad, g.fecha_objetivo NULLS LAST, sif.normalizar_nombre(g.nombre), g.id`)) as unknown as MetaListada[];
  return { metas: [...metas], total: await db.$count(metaFinanciera, eq(metaFinanciera.perfilId, perfilId)) };
}

export interface MovimientoMeta {
  id: string;
  planeado: boolean;
  fecha: string;
  sentido: Sentido;
  /** Lo que sumó o restó, en la moneda de la meta y sin lo que se deshizo. */
  monto: string;
  /** Su nombre en la lista: de dónde salió o a dónde llegó. */
  cuenta: string | null;
}

/** HU-05. */
export async function detalleMeta(db: Db, perfilId: string, id: string) {
  if (!esUuid(id)) return null;
  const [base] = (await db.execute(sql`SELECT ${COLUMNAS} FROM meta_financiera g ${UNIONES} WHERE g.perfil_id = ${perfilId} AND g.id = ${id}::uuid`)) as unknown as MetaListada[];
  if (!base) return null;
  const [fila] = await db.select().from(metaFinanciera).where(suya(perfilId, id));
  const movimientos = (await db.execute(sql`
    SELECT y.* FROM (
      SELECT t.id::text, t.estado_transaccion = 'Planeada' AS planeado, COALESCE(t.fecha_real, t.fecha_esperada)::text AS fecha, t.sentido_meta AS sentido, t.fecha_registro,
             COALESCE(sif.monto_meta(g.moneda, t.moneda, sif.neto_transaccion(t, 'real'), CASE WHEN t.monto_destino IS NOT NULL THEN sif.neto_transaccion(t, 'destino') END), t.monto_esperado)::text AS monto,
             (SELECT ${nombreProducto(sql`v`)} FROM vw_producto_saldo v WHERE v.perfil_id = t.perfil_id
                AND v.producto_id = CASE WHEN t.sentido_meta = 'Aportacion' THEN COALESCE(t.producto_origen_id, t.producto_destino_id) ELSE COALESCE(t.producto_destino_id, t.producto_origen_id) END) AS cuenta
        FROM transaccion t JOIN meta_financiera g ON g.perfil_id = t.perfil_id AND g.id = t.meta_financiera_id
       WHERE t.perfil_id = ${perfilId} AND t.meta_financiera_id = ${id}::uuid AND t.estado_transaccion <> 'Anulada' AND t.transaccion_revertida_id IS NULL) y
     WHERE y.monto::numeric > 0 ORDER BY CASE WHEN y.planeado THEN y.fecha END, y.fecha DESC, y.fecha_registro DESC, y.id`)) as unknown as MovimientoMeta[];
  return { ...base, fila: fila!, planeados: [...movimientos].filter((x) => x.planeado), movimientos: [...movimientos].filter((x) => !x.planeado) };
}
export type DetalleMeta = NonNullable<Awaited<ReturnType<typeof detalleMeta>>>;
