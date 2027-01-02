/** Consultas de movimientos: lo que ofrece el formulario, el listado (EP-10 HU-08) y el detalle (HU-09). */
import { and, eq, sql, type SQL } from "drizzle-orm";
import { cuentaPorCobrar, transaccion } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import type { Moneda } from "@/lib/dinero";
import { esFecha, hoy as hoyEs } from "@/lib/fechas";
import { esUuid } from "@/lib/texto";
import { opcionesContraparte } from "@/modules/contrapartes/contrapartes";
import { adjuntosDe } from "@/modules/adjuntos/adjuntos";
import { comprasMeses } from "@/modules/deudas/comprasMeses";
import { tipoCambioEn } from "@/modules/productos/tipoCambio";
import { etiquetasDe, opcionesEtiqueta } from "@/modules/etiquetas/etiquetas";
import { opcionesMeta } from "@/modules/metas/vinculo";
import { opcionesConcepto } from "@/modules/presupuesto/vinculo";
import { opcionesServicio } from "@/modules/servicios/vinculo";
import { PUEDE_CAMBIAR_SERVICIO, PUEDE_CAMBIAR_VINCULO } from "./movimientos";
import { arbolCategorias } from "@/modules/perfil-miembros/categorias";
import { listarMiembros } from "@/modules/perfil-miembros/miembros";
import { repartoDe, repartoPredeterminado } from "@/modules/reparto/reglas";
import { listarTarjetas, MODALIDADES, TIPOS_TARJETA } from "@/modules/tarjetas/tarjetas";
import { AMBITOS, ESTADOS, TIPOS, type Tipo } from "./catalogos";

type Estado = keyof typeof ESTADOS;
type Ambito = keyof typeof AMBITOS;

/** Un apartado lleva el nombre de su cuenta: "BBVA › Viaje". Espera vw_producto_saldo con ese alias. */
export const nombreProducto = (s: SQL) => sql`(SELECT COALESCE(cp.nombre || ' › ', '') || ${s}.nombre FROM (SELECT 1) uno LEFT JOIN cuenta cp ON cp.perfil_id = ${s}.perfil_id AND cp.id = ${s}.cuenta_padre_id)`;

/** Lo ya revertido de `t` (I-1): en la moneda de su monto o, del lado `destino`, en la de llegada. `solo` limita qué reversiones (`z`) cuentan. */
const revertido = (lado: "real" | "destino" = "real", solo = sql`true`) => sql`COALESCE((SELECT sum(sif.importe_revertido(z.moneda, z.monto_real, z.monto_destino, t.moneda, ${sql.raw(`'${lado}'`)})) FROM transaccion z
  WHERE z.perfil_id = t.perfil_id AND z.transaccion_revertida_id = t.id AND z.estado_transaccion = 'Confirmada' AND ${solo}), 0)`;
const REVERTIDO = revertido();

export interface OpcionProducto {
  id: string;
  nombre: string;
  tipo: "Cuenta" | "Apartado" | "Inversion" | "Deuda";
  moneda: Moneda;
  /** Ids de sus titulares; los de un apartado son los de su cuenta. */
  titulares: string[];
  /** El último ajuste ya incluye lo que pasó antes de esa fecha. */
  ultimoAjuste: string | null;
  activo: boolean;
  esTarjeta: boolean;
  /** Una deuda pagada que no es tarjeta: ya no se ofrece para movimientos nuevos. */
  liquidada: boolean;
  /** En una deuda, lo que se debe. */
  saldo: string;
}

export async function opcionesProducto(db: Db, perfilId: string): Promise<OpcionProducto[]> {
  const filas = await db.execute(sql`
    SELECT s.producto_id::text AS id, ${nombreProducto(sql`s`)} AS nombre, s.tipo_producto AS tipo, s.moneda, s.estado <> 'Inactivo' AS activo, s.saldo::text,
           d.tipo IS NOT DISTINCT FROM 'TarjetaCredito' AS "esTarjeta", s.estado = 'Liquidada' AND s.saldo = 0 AND d.tipo <> 'TarjetaCredito' AS liquidada,
           (SELECT json_agg(t.miembro_id) FROM producto_titular t WHERE t.perfil_id = s.perfil_id AND t.producto_id = COALESCE(s.cuenta_padre_id, s.producto_id)) AS titulares,
           (SELECT max(t.fecha_real)::text FROM transaccion t
             WHERE t.perfil_id = s.perfil_id AND t.tipo = 'Ajuste' AND t.transaccion_revertida_id IS NULL
               AND t.monto_real > ${REVERTIDO}
               AND s.producto_id IN (t.producto_origen_id, t.producto_destino_id)) AS "ultimoAjuste"
      FROM vw_producto_saldo s
      LEFT JOIN deuda d ON d.perfil_id = s.perfil_id AND d.id = s.producto_id
     WHERE s.perfil_id = ${perfilId}
     ORDER BY s.estado = 'Inactivo', sif.normalizar_nombre(${nombreProducto(sql`s`)}), s.producto_id`);
  return [...(filas as unknown as OpcionProducto[])];
}

/** Categorías en una lista plana: "Servicios › Luz". */
export async function opcionesCategoria(db: Db, perfilId: string) {
  return (await arbolCategorias(db, perfilId)).flatMap((c) =>
    [c, ...c.hijas].map((h) => ({
      id: h.id,
      nombre: h.id === c.id ? h.nombre : `${c.nombre} › ${h.nombre}`,
      /** La de su categoría base; una subcategoría lleva la de su padre. */
      clave: c.claveBase,
      activa: h.estado === "Activo",
      aplica: [h.aplicaGasto && "Gasto", h.aplicaIngreso && "Ingreso", h.aplicaTransferencia && "Transferencia"].filter(Boolean) as Tipo[],
    })),
  );
}

/**
 * Lo que necesita el formulario de alta (HU-01, HU-07 y HU-11). Solo ofrece lo activo (RT-02, regla 4) y lo que aún se debe;
 * `usados` son los productos del movimiento que se corrige, que se ofrecen aunque sean una deuda liquidada.
 */
export async function opcionesMovimiento(db: Db, perfilId: string, usados: (string | null)[] = [], hoy: string = hoyEs()) {
  const miembros = (await listarMiembros(db, perfilId)).filter((m) => m.estado === "Activo");
  return {
    productos: (await opcionesProducto(db, perfilId)).filter((p) => p.activo && (!p.liquidada || usados.includes(p.id))),
    categorias: (await opcionesCategoria(db, perfilId)).filter((c) => c.activa),
    tarjetas: (await listarTarjetas(db, perfilId)).filter((t) => t.estado === "Activo").map((t) => ({ id: t.id, nombre: nombreTarjeta(t), productoId: t.productoId })),
    miembros: miembros.map((m) => ({ id: m.id, nombre: m.nombre, principal: m.rol === "Principal" })),
    contrapartes: await opcionesContraparte(db, perfilId),
    /** El predeterminado de lo compartido. */
    reparto: await repartoPredeterminado(db, perfilId),
    servicios: await opcionesServicio(db, perfilId, hoy),
    metas: await opcionesMeta(db, perfilId),
    conceptos: await opcionesConcepto(db, perfilId),
    /** El último, para estimar un pago que sale de una cuenta en otra moneda. */
    tipoCambio: await tipoCambioEn(db, perfilId, hoy),
    etiquetas: (await opcionesEtiqueta(db, perfilId)).map((e) => e.nombre),
  };
}
export type OpcionesMovimiento = Awaited<ReturnType<typeof opcionesMovimiento>>;

export const nombreTarjeta = (t: { alias: string | null; tipo: keyof typeof TIPOS_TARJETA; modalidad: keyof typeof MODALIDADES; terminacion: string }) =>
  `${t.alias ?? `${TIPOS_TARJETA[t.tipo]} ${MODALIDADES[t.modalidad].toLowerCase()}`} •••• ${t.terminacion}`;

/** RT-06. */
export const POR_PAGINA = 50;

export interface FiltroMovimientos {
  desde?: string;
  hasta?: string;
  tipo?: string;
  estado?: string;
  producto?: string;
  tarjeta?: string;
  categoria?: string;
  miembro?: string;
  ambito?: string;
  vinculo?: string;
  etiqueta?: string;
  /** Sin los planeados, que la pantalla muestra aparte. */
  sinPlaneados?: boolean;
  /** Del más antiguo al más reciente. */
  ascendente?: boolean;
  /** Muestra también lo corregido y lo deshecho, con sus montos originales. */
  correcciones?: boolean;
  pagina?: number;
}

export interface MovimientoListado {
  id: string;
  fecha: string;
  tipo: Tipo;
  estado: Estado;
  monto: string;
  moneda: Moneda;
  montoDestino: string | null;
  monedaDestino: Moneda | null;
  categoria: string | null;
  contraparte: string | null;
  origen: string | null;
  destino: string | null;
  /** El producto que pagó, recibió o se ajustó es una deuda. */
  enDeuda: boolean;
  ambito: Ambito | null;
  responsable: string | null;
  notas: string | null;
  /** Lo que deben terceros de este gasto. */
  porCobrar: string | null;
  esCobro: boolean;
  esReversion: boolean;
  /** Si se deshizo, y si otro movimiento lo reemplaza (HU-10 y HU-12). */
  deshecho: "todo" | "parte" | null;
  corregidoPor: string | null;
  /** Con un miembro elegido, su parte; null en transferencias y ajustes. */
  parte: string | null;
}

const COLUMNAS = sql`
  t.id::text, COALESCE(t.fecha_real, t.fecha_esperada)::text AS fecha, t.tipo, t.estado_transaccion AS estado,
  COALESCE(t.monto_real, t.monto_esperado)::text AS monto, t.moneda, t.monto_destino::text AS "montoDestino",
  d.moneda AS "monedaDestino", COALESCE(kp.nombre || ' › ', '') || k.nombre AS categoria, c.nombre AS contraparte,
  CASE WHEN o.producto_id IS NOT NULL THEN ${nombreProducto(sql`o`)} END AS origen,
  CASE WHEN d.producto_id IS NOT NULL THEN ${nombreProducto(sql`d`)} END AS destino,
  COALESCE(o.tipo_producto, d.tipo_producto) = 'Deuda' AS "enDeuda",
  t.ambito, r.nombre AS responsable, t.notas,
  (SELECT NULLIF(sum(x.monto - COALESCE((SELECT sum(j.monto) FROM cuenta_por_cobrar_ajuste j WHERE j.perfil_id = x.perfil_id AND j.cuenta_por_cobrar_id = x.id), 0)), 0)::text
     FROM cuenta_por_cobrar x WHERE x.perfil_id = t.perfil_id AND x.transaccion_id = t.id) AS "porCobrar",
  t.cuenta_por_cobrar_id IS NOT NULL AND t.transaccion_revertida_id IS NULL AS "esCobro", t.transaccion_revertida_id IS NOT NULL AS "esReversion",
  (SELECT CASE WHEN q.v = 0 THEN NULL WHEN q.v = t.monto_real THEN 'todo' ELSE 'parte' END FROM (SELECT ${REVERTIDO} AS v) q) AS deshecho,
  (SELECT n.id::text FROM transaccion n WHERE n.perfil_id = t.perfil_id AND n.transaccion_corregida_id = t.id AND n.estado_transaccion <> 'Anulada') AS "corregidoPor"`;
const UNIONES = sql`
  LEFT JOIN categoria k         ON k.perfil_id = t.perfil_id AND k.id = t.categoria_id
  LEFT JOIN categoria kp        ON kp.perfil_id = k.perfil_id AND kp.id = k.categoria_padre_id
  LEFT JOIN contraparte c       ON c.perfil_id = t.perfil_id AND c.id = t.contraparte_id
  LEFT JOIN vw_producto_saldo o ON o.perfil_id = t.perfil_id AND o.producto_id = t.producto_origen_id
  LEFT JOIN vw_producto_saldo d ON d.perfil_id = t.perfil_id AND d.producto_id = t.producto_destino_id
  LEFT JOIN miembro r           ON r.perfil_id = t.perfil_id AND r.id = t.responsable_miembro_id`;

/**
 * Sin las correcciones, la lista muestra cada movimiento como quedó y suma lo mismo que completa:
 * - Una reversión solo se ve si es dinero que de verdad regresó (Ingreso o Gasto). Un Ajuste o una Transferencia invertida
 *   se descuentan del original, que no se ve si queda en cero.
 * - De un movimiento corregido solo se ve el que tomó su lugar, que ya trae descontadas sus devoluciones.
 */
const SE_DESCUENTA = (z: SQL) => sql`${z}.tipo IN ('Ajuste', 'Transferencia')`;
const NETO = sql`(t.monto_real - ${revertido("real", SE_DESCUENTA(sql`z`))})`;
const NETO_DESTINO = sql`(t.monto_destino - ${revertido("destino", SE_DESCUENTA(sql`z`))})`;
const VIGENTE = sql`(
  NOT EXISTS (SELECT 1 FROM transaccion n WHERE n.perfil_id = t.perfil_id AND n.transaccion_corregida_id = COALESCE(t.transaccion_revertida_id, t.id) AND n.estado_transaccion <> 'Anulada')
  AND CASE WHEN t.transaccion_revertida_id IS NOT NULL THEN NOT ${SE_DESCUENTA(sql`t`)}
           ELSE t.estado_transaccion <> 'Confirmada' OR ${NETO} > 0 OR COALESCE(${NETO_DESTINO}, 0) > 0 END)`;

/**
 * HU-08: del más reciente al más antiguo. La fecha es la real o, si sigue planeada, la esperada.
 * Una cuenta incluye sus apartados, y una categoría, sus subcategorías. Un filtro que no se entiende se ignora.
 * De un miembro: los ingresos y gastos donde tiene parte, y las transferencias y ajustes de sus productos.
 * `ocultos` cuenta lo que coincide y solo se ve con `correcciones`.
 */
export async function listarMovimientos(db: Db, perfilId: string, f: FiltroMovimientos = {}): Promise<{ filas: MovimientoListado[]; total: number; ocultos: number }> {
  const id = (v?: string) => (v && esUuid(v) ? v : undefined);
  const [producto, tarjeta, categoria, miembro, etiqueta] = [id(f.producto), id(f.tarjeta), id(f.categoria), id(f.miembro), id(f.etiqueta)];
  const sentido = f.ascendente ? sql`ASC` : sql`DESC`;
  const fecha = sql`COALESCE(t.fecha_real, t.fecha_esperada)`;
  const suyos = sql`(SELECT ${producto}::uuid UNION ALL SELECT a.id FROM apartado a WHERE a.perfil_id = ${perfilId} AND a.cuenta_padre_id = ${producto}::uuid)`;
  const parte = miembro ? sql`(SELECT v.parte FROM vw_transaccion_parte_miembro v WHERE v.perfil_id = t.perfil_id AND v.transaccion_id = t.id AND v.miembro_id = ${miembro}::uuid)` : sql`NULL::numeric`;
  const condiciones = [
    sql`t.perfil_id = ${perfilId}`,
    f.desde && esFecha(f.desde) ? sql`${fecha} >= ${f.desde}::date` : undefined,
    f.hasta && esFecha(f.hasta) ? sql`${fecha} <= ${f.hasta}::date` : undefined,
    f.tipo && Object.hasOwn(TIPOS, f.tipo) ? sql`t.tipo = ${f.tipo}` : undefined,
    f.estado && Object.hasOwn(ESTADOS, f.estado) ? sql`t.estado_transaccion = ${f.estado}` : undefined,
    f.ambito && Object.hasOwn(AMBITOS, f.ambito) ? sql`t.ambito = ${f.ambito}` : undefined,
    producto ? sql`(t.producto_origen_id IN ${suyos} OR t.producto_destino_id IN ${suyos})` : undefined,
    tarjeta ? sql`t.tarjeta_id = ${tarjeta}::uuid` : undefined,
    categoria ? sql`(k.id = ${categoria}::uuid OR k.categoria_padre_id = ${categoria}::uuid)` : undefined,
    etiqueta ? sql`EXISTS (SELECT 1 FROM transaccion_etiqueta x WHERE x.perfil_id = t.perfil_id AND x.transaccion_id = t.id AND x.etiqueta_id = ${etiqueta}::uuid)` : undefined,
    f.sinPlaneados ? sql`t.estado_transaccion <> 'Planeada'` : undefined,
    f.vinculo === "servicio" ? sql`t.servicio_id IS NOT NULL` : undefined,
    f.vinculo === "meta" ? sql`t.meta_financiera_id IS NOT NULL` : undefined,
    f.vinculo === "presupuesto" ? sql`t.concepto_presupuestal_id IS NOT NULL` : undefined,
    f.vinculo === "cobro" ? sql`t.cuenta_por_cobrar_id IS NOT NULL` : undefined,
    f.vinculo === "porCobrar"
      ? sql`EXISTS (SELECT 1 FROM cuenta_por_cobrar x WHERE x.perfil_id = t.perfil_id AND x.transaccion_id = t.id)`
      : undefined,
    miembro
      ? sql`(CASE WHEN t.tipo IN ('Ingreso', 'Gasto') THEN p.parte IS NOT NULL
                  ELSE EXISTS (SELECT 1 FROM producto_titular pt
                                WHERE pt.perfil_id = t.perfil_id AND pt.miembro_id = ${miembro}::uuid
                                  AND pt.producto_id IN (COALESCE(o.cuenta_padre_id, o.producto_id), COALESCE(d.cuenta_padre_id, d.producto_id))) END)`
      : undefined,
  ].filter((c) => c !== undefined);
  // `elegidos` se calcula una sola vez, para contar y para la página. OFFSET 0 evita que la parte se calcule dos veces por fila.
  // Sin las correcciones, el monto es lo que queda, y "deshecho" habla solo de las devoluciones que sí se ven.
  const comoQuedo = f.correcciones
    ? sql``
    : sql`, CASE WHEN t.estado_transaccion = 'Confirmada' AND t.transaccion_revertida_id IS NULL THEN
        jsonb_build_object('monto', ${NETO}::text, 'montoDestino', ${NETO_DESTINO}::text,
          'deshecho', (SELECT CASE WHEN q.v = 0 THEN NULL WHEN q.v = ${NETO} THEN 'todo' ELSE 'parte' END FROM (SELECT ${revertido("real", sql`NOT ${SE_DESCUENTA(sql`z`)}`)} AS v) q)) END AS quedo`;
  type Fila = MovimientoListado & { total: number; ocultos: number; quedo?: Pick<MovimientoListado, "monto" | "montoDestino" | "deshecho"> | null };
  const filas = (await db.execute(sql`
    WITH elegidos AS MATERIALIZED (
      SELECT t.id, ${fecha} AS orden, t.fecha_registro, p.parte, ${VIGENTE} AS vigente
        FROM transaccion t ${UNIONES}
        CROSS JOIN LATERAL (SELECT ${parte} AS parte OFFSET 0) p
       WHERE ${sql.join(condiciones, sql` AND `)})
    SELECT ${COLUMNAS}, e.parte::text AS parte, n.total, n.ocultos ${comoQuedo}
      FROM (SELECT count(*) FILTER (WHERE ${f.correcciones ? sql`true` : sql`vigente`})::int AS total, count(*) FILTER (WHERE NOT vigente)::int AS ocultos FROM elegidos) n
      LEFT JOIN (SELECT * FROM elegidos ${f.correcciones ? sql`` : sql`WHERE vigente`} ORDER BY orden ${sentido}, fecha_registro ${sentido}, id LIMIT ${POR_PAGINA} OFFSET ${(Math.max(1, f.pagina ?? 1) - 1) * POR_PAGINA}) e ON true
      LEFT JOIN transaccion t ON t.perfil_id = ${perfilId} AND t.id = e.id ${UNIONES}
     ORDER BY e.orden ${sentido}, e.fecha_registro ${sentido}, e.id`)) as unknown as Fila[];
  // Siempre viene al menos un renglón, con los totales; sin Id si la página está vacía.
  const { total, ocultos } = filas[0]!;
  return { filas: filas.filter((m) => m.id).map(({ quedo, ...m }) => ({ ...m, ...quedo })), total, ocultos };
}

/** Los valores llegan como texto, también los montos. */
export interface CambioBitacora {
  cuando: string;
  entidad: "transaccion" | "cuenta_por_cobrar";
  accion: string;
  antes: Record<string, string | null> | null;
  despues: Record<string, string | null> | null;
  /** De una cuenta por cobrar, quién debe. */
  quien: string | null;
}

/** Los cobros de lo que deben de un gasto, por lo que queda de cada uno; los que se deshicieron por completo no aparecen. */
export async function cobrosVigentes(db: Db, perfilId: string, gastoId: string) {
  const filas = await db.execute(sql`
    SELECT y.* FROM (
      SELECT t.id::text, t.cuenta_por_cobrar_id::text AS "porCobrarId", t.producto_destino_id::text AS "productoId", t.moneda, t.fecha_real::text AS fecha, t.notas,
             t.fecha_registro, (t.monto_real - ${REVERTIDO})::text AS monto
        FROM transaccion t JOIN cuenta_por_cobrar x ON x.perfil_id = t.perfil_id AND x.id = t.cuenta_por_cobrar_id
       WHERE t.perfil_id = ${perfilId} AND x.transaccion_id = ${gastoId}::uuid AND t.estado_transaccion = 'Confirmada' AND t.transaccion_revertida_id IS NULL) y
     WHERE y.monto::numeric > 0 ORDER BY y.fecha, y.fecha_registro, y.id`);
  return [...(filas as unknown as { id: string; porCobrarId: string; productoId: string; moneda: Moneda; fecha: string; notas: string | null; monto: string }[])];
}

/** HU-09: quién pagó, de quién es, qué se debe, qué saldos cambió y su historia. */
export async function detalleMovimiento(db: Db, perfilId: string, id: string, hoy: string = hoyEs()) {
  if (!esUuid(id)) return null;
  const [base] = (await db.execute(sql`
    SELECT ${COLUMNAS}, NULL AS parte, COALESCE(o.tipo_producto, d.tipo_producto) AS "tipoProducto"
      FROM transaccion t ${UNIONES} WHERE t.perfil_id = ${perfilId} AND t.id = ${id}::uuid`)) as unknown as (MovimientoListado & { /** El que pagó o recibió. */ tipoProducto: OpcionProducto["tipo"] })[];
  if (!base) return null;
  const [t] = await db.select().from(transaccion).where(and(eq(transaccion.perfilId, perfilId), eq(transaccion.id, id)));
  const consulta = async <T>(q: SQL) => [...((await db.execute(q)) as unknown as T[])];
  const producto = t!.productoOrigenId ?? t!.productoDestinoId;
  return {
    ...base,
    fila: t!,
    /** Si fue a meses, su plan (T-1). */
    aMeses: (await comprasMeses(db, perfilId, { transaccionId: id }, hoy))[0],
    tarjeta: (await consulta<Parameters<typeof nombreTarjeta>[0] & { usa: string }>(sql`
      SELECT x.alias, x.tipo_tarjeta AS tipo, x.modalidad, x.terminacion, m.nombre AS usa FROM tarjeta x
        JOIN miembro m ON m.perfil_id = x.perfil_id AND m.id = x.titular_miembro_id
       WHERE x.perfil_id = ${perfilId} AND x.id = ${t!.tarjetaId}::uuid`))[0],
    /** Titulares del producto que pagó o recibió. */
    titulares: await consulta<{ nombre: string; porcentaje: string }>(sql`
      SELECT m.nombre, pt.porcentaje::text FROM producto_titular pt
        JOIN miembro m ON m.perfil_id = pt.perfil_id AND m.id = pt.miembro_id
       WHERE pt.perfil_id = ${perfilId}
         AND pt.producto_id = COALESCE((SELECT a.cuenta_padre_id FROM apartado a WHERE a.perfil_id = ${perfilId} AND a.id = ${producto}::uuid), ${producto}::uuid)
       ORDER BY m.rol, m.nombre`),
    /** El servicio que se paga (HU-06), y si todavía se puede cambiar. */
    servicio: (await consulta<{ id: string; nombre: string; importe: string; moneda: Moneda }>(sql`SELECT s.id::text, s.nombre, s.importe_actual::text AS importe, s.moneda FROM servicio s WHERE s.perfil_id = ${perfilId} AND s.id = ${t!.servicioId}::uuid`))[0],
    cambiaServicio: (await consulta<{ v: boolean }>(sql`SELECT ${PUEDE_CAMBIAR_SERVICIO} AS v FROM transaccion WHERE perfil_id = ${perfilId} AND id = ${id}::uuid`))[0]!.v,
    /** La meta a la que suma o de la que resta, y el renglón del presupuesto en el que cuenta, si se eligió. */
    meta: (await consulta<{ id: string; nombre: string }>(sql`SELECT g.id::text, g.nombre FROM meta_financiera g WHERE g.perfil_id = ${perfilId} AND g.id = ${t!.metaFinancieraId}::uuid`))[0],
    concepto: (await consulta<{ id: string; nombre: string; periodo: string; abierto: boolean }>(sql`
      SELECT c.id::text, c.nombre, p.periodo, p.estado = 'Abierto' AS abierto FROM concepto_presupuestal c JOIN presupuesto p ON p.perfil_id = c.perfil_id AND p.id = c.presupuesto_id
       WHERE c.perfil_id = ${perfilId} AND c.id = ${t!.conceptoPresupuestalId}::uuid`))[0],
    cambiaVinculo: (await consulta<{ v: boolean }>(sql`SELECT ${PUEDE_CAMBIAR_VINCULO} AS v FROM transaccion WHERE perfil_id = ${perfilId} AND id = ${id}::uuid`))[0]!.v,
    etiquetas: await etiquetasDe(db, perfilId, id),
    adjuntos: await adjuntosDe(db, perfilId, id),
    partes: await consulta<{ nombre: string; parte: string }>(sql`
      SELECT m.nombre, v.parte::text FROM vw_transaccion_parte_miembro v
        JOIN miembro m ON m.perfil_id = v.perfil_id AND m.id = v.miembro_id
       WHERE v.perfil_id = ${perfilId} AND v.transaccion_id = ${id}::uuid ORDER BY m.rol, m.nombre`),
    reparto: await repartoDe(db, perfilId, id),
    deben: await consulta<{ id: string; quien: string; monto: string; estado: (typeof cuentaPorCobrar.$inferSelect)["estado"]; pendiente: string; condonado: string | null; notas: string | null; compromiso: string | null; reducido: string; contraparteId: string }>(sql`
      SELECT x.id::text, k.nombre AS quien, k.id::text AS "contraparteId", x.monto::text, x.estado,
             COALESCE((SELECT sum(j.monto) FROM cuenta_por_cobrar_ajuste j WHERE j.perfil_id = x.perfil_id AND j.cuenta_por_cobrar_id = x.id), 0)::text AS reducido, v.saldo_por_cobrar::text AS pendiente, x.monto_condonado::text AS condonado,
             x.notas, x.fecha_compromiso::text AS compromiso
        FROM cuenta_por_cobrar x
        JOIN contraparte k ON k.perfil_id = x.perfil_id AND k.id = x.contraparte_id
        JOIN vw_saldo_por_cobrar v ON v.perfil_id = x.perfil_id AND v.cuenta_por_cobrar_id = x.id
       WHERE x.perfil_id = ${perfilId} AND x.transaccion_id = ${id}::uuid ORDER BY k.nombre, x.id`),
    /** Los cobros de lo que se debe de este gasto. */
    cobros: await cobrosVigentes(db, perfilId, id),
    /** La original, lo que la deshizo y el movimiento correcto, en orden (HU-12). Solo este, si nunca se corrigió. */
    cadena: await consulta<MovimientoListado & { notas: string | null }>(sql`
      WITH RECURSIVE arriba AS (
        SELECT b.id, b.transaccion_corregida_id, 0 AS n FROM transaccion b
         WHERE b.perfil_id = ${perfilId} AND b.id = ${t!.transaccionRevertidaId ?? id}::uuid
        UNION ALL
        SELECT b.id, b.transaccion_corregida_id, a.n + 1 FROM transaccion b JOIN arriba a ON b.id = a.transaccion_corregida_id WHERE b.perfil_id = ${perfilId}),
      abajo AS (
        SELECT x.id, 0 AS n FROM (SELECT id FROM arriba ORDER BY n DESC LIMIT 1) x
        UNION ALL
        SELECT b.id, a.n + 1 FROM transaccion b JOIN abajo a ON b.transaccion_corregida_id = a.id WHERE b.perfil_id = ${perfilId})
      SELECT ${COLUMNAS}, NULL AS parte
        FROM abajo JOIN transaccion t ON t.perfil_id = ${perfilId} AND abajo.id IN (t.id, t.transaccion_revertida_id) ${UNIONES}
       ORDER BY abajo.n, t.transaccion_revertida_id IS NOT NULL, t.fecha_registro, t.id`),
    /** Si es un cobro, el gasto de donde viene. */
    gasto: (await consulta<{ id: string; fecha: string }>(sql`
      SELECT g.id::text, g.fecha_real::text AS fecha FROM cuenta_por_cobrar x JOIN transaccion g ON g.perfil_id = x.perfil_id AND g.id = x.transaccion_id
       WHERE x.perfil_id = ${perfilId} AND x.id = ${t!.cuentaPorCobrarId}::uuid`))[0],
    /** Lo que cambió cada saldo, con la misma regla que lo movió. */
    efectos: await consulta<{ nombre: string; moneda: Moneda; cambio: string; deuda: boolean }>(sql`
      SELECT ${nombreProducto(sql`s`)} AS nombre, s.moneda, sum(e.delta)::text AS cambio, s.tipo_producto = 'Deuda' AS deuda
        FROM transaccion t CROSS JOIN LATERAL sif.deltas_transaccion(t) e
        JOIN vw_producto_saldo s ON s.perfil_id = t.perfil_id AND s.producto_id = e.registro_id
       WHERE t.perfil_id = ${perfilId} AND t.id = ${id}::uuid AND e.tabla <> 'meta_financiera'
       GROUP BY s.perfil_id, s.producto_id, s.cuenta_padre_id, s.nombre, s.moneda, s.tipo_producto HAVING sum(e.delta) <> 0
       ORDER BY s.cuenta_padre_id IS NOT NULL, 1`),
    bitacora: await consulta<CambioBitacora>(sql`
      SELECT b.fecha_hora::text AS cuando, b.entidad, b.accion, (SELECT jsonb_object_agg(key, value) FROM jsonb_each_text(b.valor_anterior)) AS antes,
             (SELECT jsonb_object_agg(key, value) FROM jsonb_each_text(b.valor_nuevo)) AS despues, k.nombre AS quien
        FROM bitacora_cambio b
        LEFT JOIN cuenta_por_cobrar x ON x.perfil_id = b.perfil_id AND b.entidad = 'cuenta_por_cobrar' AND x.id::text = b.registro_id
        LEFT JOIN contraparte k ON k.perfil_id = x.perfil_id AND k.id = x.contraparte_id
       WHERE b.perfil_id = ${perfilId}
         AND ((b.entidad = 'transaccion' AND b.registro_id = ${id}) OR (x.transaccion_id = ${id}::uuid AND b.accion <> 'Alta'))
       ORDER BY b.id`),
  };
}
export type DetalleMovimiento = NonNullable<Awaited<ReturnType<typeof detalleMovimiento>>>;
