/**
 * Deudas (EP-4 HU-01, HU-02 y HU-05 a HU-08). El saldo nunca se escribe aquí: nace en 0 y el inicial es un Ajuste (D2).
 * Un pago es una Transferencia hacia la deuda (HU-03, registrarMovimiento), y Activa o Liquidada lo decide la base (HU-04).
 */
import { and, eq, sql, type SQL } from "drizzle-orm";
import { contraparte, deuda, producto, vwDeudaCosto } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { aEntero, deEntero, esCero, esNegativo, leerMonto, sinSigno, type Moneda } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { esFecha, exigirFechaPasada } from "@/lib/fechas";
import { esUuid, leerEntero, obligatorio } from "@/lib/texto";
import { resolverContraparte, type ContraparteElegida } from "@/modules/contrapartes/contrapartes";
import { obtenerProducto } from "@/modules/productos/cuentas";
import { tipoCambioEn } from "@/modules/productos/tipoCambio";
import { cambiarTitulares, guardarTitulares, prepararTitulares, titularesDe } from "@/modules/productos/titulares";
import { registrarTransaccion } from "@/modules/transacciones/confirmarTransaccion";
import { leerMontoPositivo, registrarMovimiento } from "@/modules/transacciones/movimientos";
import { llevaCantidadPagos, PERIODICIDADES, TIPOS_DEUDA, type Periodicidad, type Situacion, type TipoDeuda } from "./catalogos";

/** Lo que también se puede cambiar después (HU-02). */
export interface DatosDeuda {
  nombre: string;
  contraparte: ContraparteElegida;
  titulares: Record<string, string>;
  fechaVencimiento?: string;
  pagoEsperado?: string;
  periodicidad?: string;
  generaIntereses?: boolean;
  tasa?: string;
  /** Lo que se recibió, neto. En una tarjeta no se pide. Al editar, sin él no cambia. */
  montoOriginal?: string;
  /** Lo que se pagó antes de registrarla en SIF (T-4). Vacío: al crearla, lo que se recibió menos lo que se debe; al editarla, nada. */
  pagadoAntes?: string;
  /** Solo tarjeta de crédito: el corte es un día del mes o, con "dias", cada tantos días (T-2). */
  ciclo?: string;
  cicloDias?: string;
  /** Un corte que se conoce; los demás se cuentan desde ahí. */
  corteReferencia?: string;
  diasParaPagar?: string;
  diaCorte?: string;
  diaLimite?: string;
  limiteCredito?: string;
  /**
   * Al editar, si cambian el corte o la fecha límite: "banco", si el banco los cambió y valen desde el siguiente corte; si no, estaban
   * mal y los estados de cuenta se rehacen con las fechas nuevas (U-3).
   */
  cortes?: string;
}
export interface NuevaDeuda extends DatosDeuda {
  tipo: string;
  moneda: string;
  saldoInicial: string;
  fechaSaldo: string;
  fechaOrigen?: string;
  cantidadPagos?: string;
}

function leerTasa(valor: string | undefined): string {
  const tasa = leerMonto(valor ?? "", "la tasa anual", { decimales: 6 });
  if (esCero(tasa) || tasa.split(".")[0]!.replace(/^0+/, "").length > 3) throw new ErrorSif("La tasa anual debe ser mayor que 0 y menor que 1,000 %.");
  return tasa;
}

function leerPeriodicidad(valor: string | undefined): Periodicidad | null {
  if (valor && !Object.hasOwn(PERIODICIDADES, valor)) throw new ErrorSif("Elige cada cuándo se paga.");
  return (valor as Periodicidad) || null;
}

/** T-2: o un día fijo del mes, o cada tantos días desde un corte conocido. */
function leerCiclo(d: DatosDeuda) {
  if (d.ciclo !== "dias") {
    return {
      diaCorte: leerEntero(d.diaCorte, "el día de corte", 31),
      diaLimitePago: leerEntero(d.diaLimite, "el día límite de pago", 31),
      cicloDias: null, corteReferencia: null, diasParaPagar: null,
    };
  }
  if (!d.corteReferencia || !esFecha(d.corteReferencia)) throw new ErrorSif("Escribe la fecha de uno de sus cortes.");
  return {
    diaCorte: null, diaLimitePago: null,
    cicloDias: leerEntero(d.cicloDias, "cada cuántos días corta", 60, 7),
    corteReferencia: d.corteReferencia,
    diasParaPagar: leerEntero(d.diasParaPagar, "cuántos días hay para pagar", 60),
  };
}

async function condiciones(db: Db, perfilId: string, tipo: TipoDeuda, d: DatosDeuda) {
  const contraparteId = await resolverContraparte(db, perfilId, d.contraparte);
  if (!contraparteId) throw new ErrorSif("Escribe a quién se le debe.");
  if (d.fechaVencimiento && !esFecha(d.fechaVencimiento)) throw new ErrorSif("La fecha de vencimiento no es válida.");
  const comunes = {
    nombre: obligatorio(d.nombre, "el nombre de la deuda", 60),
    contraparteId,
    generaIntereses: d.generaIntereses ?? false,
    tasa: d.generaIntereses && d.tasa?.trim() ? leerTasa(d.tasa) : null,
  };
  if (tipo === "TarjetaCredito") {
    return {
      ...comunes,
      ...leerCiclo(d),
      limiteCredito: d.limiteCredito?.trim() ? leerMontoPositivo(d.limiteCredito, "el límite de crédito") : null,
    };
  }
  return {
    ...comunes,
    fechaVencimiento: d.fechaVencimiento || null,
    periodicidad: leerPeriodicidad(d.periodicidad),
    pagoEsperado: d.pagoEsperado?.trim() ? leerMontoPositivo(d.pagoEsperado, "el pago esperado") : null,
  };
}

/** P-13a: el pago fijo que se propone. Nunca se guarda solo. */
export async function sugerirPago(db: Db, d: { saldo: string; tasa?: string; periodicidad?: string; cantidadPagos?: string }): Promise<string> {
  const saldo = leerMontoPositivo(d.saldo, "lo que se debe");
  const pagos = leerEntero(d.cantidadPagos, "la cantidad de pagos", 1200);
  const periodicidad = leerPeriodicidad(d.periodicidad);
  if (!periodicidad) throw new ErrorSif("Elige cada cuándo se paga.");
  const tasa = d.tasa?.trim() ? leerTasa(d.tasa) : null;
  const [r] = (await db.execute(sql`SELECT sif.pago_sugerido(${saldo}::numeric, ${tasa}::numeric, ${periodicidad}::periodicidad, ${pagos}::integer)::text AS pago`)) as unknown as { pago: string }[];
  return r!.pago;
}

/** HU-01. */
export async function crearDeuda(db: Db, perfilId: string, datos: NuevaDeuda, hoy: string): Promise<string> {
  if (!Object.hasOwn(TIPOS_DEUDA, datos.tipo)) throw new ErrorSif("Elige el tipo de deuda.");
  const tipo = datos.tipo as TipoDeuda;
  if (datos.moneda !== "MXN" && datos.moneda !== "USD") throw new ErrorSif("Elige la moneda de la deuda.");
  const esTarjeta = tipo === "TarjetaCredito";
  const saldo = esTarjeta ? leerMonto(datos.saldoInicial.trim() || "0", "lo que se debe", { negativo: true }) : leerMontoPositivo(datos.saldoInicial, "lo que se debe");
  const fechaOrigen = datos.fechaOrigen ? exigirFechaPasada(datos.fechaOrigen, hoy) : null;
  const fechaSaldo = exigirFechaPasada(datos.fechaSaldo, hoy);
  if (fechaOrigen && fechaSaldo < fechaOrigen) throw new ErrorSif("La fecha de lo que se debe no puede ser anterior a la fecha en que empezó la deuda.");
  const valores = await condiciones(db, perfilId, tipo, datos);
  const montoOriginal = esTarjeta ? "0" : leerMontoPositivo(datos.montoOriginal ?? "", "lo que se recibió");
  const falta = aEntero(montoOriginal) - aEntero(saldo);
  const pagadoAntes = esTarjeta ? "0" : datos.pagadoAntes?.trim() ? leerMonto(datos.pagadoAntes, "lo que ya habías pagado") : deEntero(falta > 0n ? falta : 0n);
  const { titularidad, filas } = await prepararTitulares(db, perfilId, datos.titulares);

  const [p] = await db.insert(producto).values({ perfilId, tipoProducto: "Deuda", moneda: datos.moneda, titularidad }).returning({ id: producto.id });
  const id = p!.id;
  await db.insert(deuda).values({
    id,
    perfilId,
    tipo,
    ...valores,
    montoOriginal,
    pagadoAntes,
    fechaOrigen,
    cantidadPagos: llevaCantidadPagos(tipo) && datos.cantidadPagos?.trim() ? leerEntero(datos.cantidadPagos, "la cantidad de pagos", 1200) : null,
  });
  await guardarTitulares(db, perfilId, id, filas);
  if (!esCero(saldo)) {
    await registrarTransaccion(db, {
      perfilId,
      estadoTransaccion: "Confirmada",
      tipo: "Ajuste",
      moneda: datos.moneda,
      // RT-02: en una deuda, el destino sube lo que se debe; el origen es saldo a favor.
      [esNegativo(saldo) ? "productoOrigenId" : "productoDestinoId"]: id,
      montoReal: sinSigno(saldo),
      fechaReal: fechaSaldo,
      notas: "Saldo inicial",
    });
  }
  return id;
}

/** HU-02. En una tarjeta, el límite de crédito nuevo aplica desde el siguiente estado de cuenta; las fechas, según `cortes`. */
export async function editarDeuda(db: Db, perfilId: string, id: string, datos: DatosDeuda, hoy: string): Promise<void> {
  await obtenerProducto(db, perfilId, id, ["Deuda"]);
  const suya = and(eq(deuda.perfilId, perfilId), eq(deuda.id, id));
  const fechas = { diaCorte: deuda.diaCorte, diaLimitePago: deuda.diaLimitePago, cicloDias: deuda.cicloDias, corteReferencia: deuda.corteReferencia, diasParaPagar: deuda.diasParaPagar };
  const [d] = await db.select({ tipo: deuda.tipo, ...fechas }).from(deuda).where(suya);
  // Los cortes que ya pasaron se cierran con las condiciones que tenían.
  if (d!.tipo === "TarjetaCredito") await db.execute(sql`SELECT sif.generar_estados_cuenta(${perfilId}::uuid, ${hoy}::date)`);
  const montos = d!.tipo !== "TarjetaCredito" && {
    ...(datos.montoOriginal !== undefined && { montoOriginal: leerMontoPositivo(datos.montoOriginal, "lo que se recibió") }),
    ...(datos.pagadoAntes !== undefined && { pagadoAntes: leerMonto(datos.pagadoAntes.trim() || "0", "lo que ya habías pagado") }),
  };
  const nuevos = await condiciones(db, perfilId, d!.tipo, datos);
  const rehacer = "diaCorte" in nuevos && datos.cortes !== "banco" && (Object.keys(fechas) as (keyof typeof fechas)[]).some((f) => d![f] !== nuevos[f]);
  if (rehacer) await db.execute(sql`SELECT set_config('sif.rehacer_cortes', ${id}, true)`);
  await db.update(deuda).set({ ...nuevos, ...montos }).where(suya);
  if (rehacer) {
    await db.execute(sql`SELECT sif.rehacer_estados_cuenta(${perfilId}::uuid, ${id}::uuid, ${hoy}::date)`);
    await db.execute(sql`SELECT set_config('sif.rehacer_cortes', '', true)`);
  }
  await cambiarTitulares(db, perfilId, id, datos.titulares);
}

export interface NuevoCargo {
  /** "intereses" o "comisiones". */
  clase: string;
  monto: string;
  fecha: string;
  /** Ya estaba dentro del saldo inicial: se guarda sin mover el saldo (P-03). */
  yaIncluido: boolean;
  deQuien?: string;
  notas?: string;
}

/** HU-08: un Gasto que sale de la deuda, así que la sube. */
export async function registrarCargo(db: Db, perfilId: string, id: string, datos: NuevoCargo, hoy: string) {
  await obtenerProducto(db, perfilId, id, ["Deuda"]);
  if (datos.clase !== "intereses" && datos.clase !== "comisiones") throw new ErrorSif("Elige qué te cobraron.");
  const [c] = (await db.execute(sql`SELECT id::text FROM categoria WHERE perfil_id = ${perfilId} AND clave_base = ${datos.clase}`)) as unknown as { id: string }[];
  return registrarMovimiento(
    db,
    perfilId,
    { tipo: "Gasto", productoId: id, monto: datos.monto, fecha: datos.fecha, categoriaId: c!.id, deQuien: datos.deQuien, notas: datos.notas, soloReferencia: datos.yaIncluido },
    hoy,
  );
}

export interface DeudaListada {
  id: string;
  nombre: string;
  tipo: TipoDeuda;
  moneda: Moneda;
  estado: "Activo" | "Liquidada" | "Inactivo";
  contraparte: string;
  titulares: { nombre: string; porcentaje: string }[];
  /** De todos, o la parte del miembro si se filtra por uno. */
  saldo: string;
  pagoEsperado: string | null;
  periodicidad: Periodicidad | null;
  disponible: string | null;
  /** Tarjeta: su próxima fecha límite y el mínimo de su último estado de cuenta. */
  proximoPago: string | null;
  minimo: string | null;
  minimoConfirmado: boolean | null;
  faltaMinimo: string | null;
  limite: string | null;
  situacion: Situacion | null;
}

export interface FiltroDeudas {
  tipo?: string;
  /** "Activa", "Liquidada", "Archivada" o "todas". Sin elegir: las activas y las tarjetas de crédito sin archivar, aunque estén en ceros. */
  estado?: string;
  miembroId?: string;
}

/** HU-06: de la que más se debe a la que menos. */
export async function listarDeudas(db: Db, perfilId: string, hoy: string, f: FiltroDeudas = {}): Promise<DeudaListada[]> {
  const estado = { Activa: sql`p.estado = 'Activo'`, Liquidada: sql`p.estado = 'Liquidada'`, Archivada: sql`p.estado = 'Inactivo'`, todas: sql`true` }[f.estado ?? ""] ?? sql`(p.estado = 'Activo' OR (d.tipo = 'TarjetaCredito' AND p.estado <> 'Inactivo'))`;
  const filas = await db.execute(sql`
    SELECT d.id::text, d.nombre, d.tipo, p.moneda, p.estado, k.nombre AS contraparte, ${f.miembroId ? sql`v.parte` : sql`d.saldo_pendiente`}::text AS saldo,
           d.pago_esperado::text AS "pagoEsperado", d.periodicidad, (d.limite_credito - d.saldo_pendiente)::text AS disponible,
           sif.proxima_fecha_pago(d, ${hoy}::date)::text AS "proximoPago",
           e.pago_minimo::text AS minimo, e.estado = 'Confirmado' AS "minimoConfirmado", y.falta_minimo::text AS "faltaMinimo", e.fecha_limite_pago::text AS limite,
           sif.situacion_estado_cuenta(e.pago_minimo, e.pago_no_generar_intereses, y.pagado, e.fecha_limite_pago, ${hoy}::date) AS situacion,
           (SELECT json_agg(json_build_object('nombre', m.nombre, 'porcentaje', t.porcentaje::text) ORDER BY m.rol, m.nombre) FROM producto_titular t
              JOIN miembro m ON m.perfil_id = t.perfil_id AND m.id = t.miembro_id WHERE t.perfil_id = d.perfil_id AND t.producto_id = d.id) AS titulares
      FROM deuda d
      JOIN producto p    ON p.perfil_id = d.perfil_id AND p.id = d.id
      JOIN contraparte k ON k.perfil_id = d.perfil_id AND k.id = d.contraparte_id
      ${f.miembroId ? sql`JOIN vw_producto_parte v ON v.perfil_id = d.perfil_id AND v.producto_id = d.id AND v.miembro_id = ${f.miembroId}::uuid` : sql``}
      LEFT JOIN LATERAL (SELECT * FROM estado_cuenta_tarjeta x WHERE x.perfil_id = d.perfil_id AND x.deuda_id = d.id ORDER BY x.fecha_corte DESC LIMIT 1) e ON true
      LEFT JOIN vw_estado_cuenta_tarjeta_pago y ON y.perfil_id = e.perfil_id AND y.estado_cuenta_tarjeta_id = e.id
     WHERE d.perfil_id = ${perfilId} AND ${estado} ${f.tipo && Object.hasOwn(TIPOS_DEUDA, f.tipo) ? sql`AND d.tipo = ${f.tipo}` : sql``}
     ORDER BY d.saldo_pendiente DESC, sif.normalizar_nombre(d.nombre), d.id`);
  return [...(filas as unknown as DeudaListada[])].map((d) => (d.minimo === null ? { ...d, situacion: null } : d));
}

export interface TotalDeudas {
  moneda: Moneda;
  hogar: string;
  miembros: { id: string; nombre: string; parte: string }[];
}

/** HU-07: en MXN con el último tipo de cambio; si hay dólares y ninguno capturado, un renglón por moneda. */
export async function totalDeudas(db: Db, perfilId: string, hoy: string): Promise<{ totales: TotalDeudas[]; tipoCambio: Awaited<ReturnType<typeof tipoCambioEn>> }> {
  const tipoCambio = await tipoCambioEn(db, perfilId, hoy);
  const consulta = (consolidar: boolean) => {
    const moneda = consolidar ? sql`'MXN'` : sql`p.moneda::text`;
    // Cada saldo se convierte y se redondea a 4 decimales antes de sumar (RT-04).
    const enPesos = (v: SQL) => (consolidar ? sql`round(${v} * CASE p.moneda WHEN 'USD' THEN ${tipoCambio?.mxnPorUsd ?? null}::numeric ELSE 1 END, 4)` : v);
    return sql`
      SELECT h.moneda, h.hogar::text,
             COALESCE((SELECT json_agg(json_build_object('id', m.id, 'nombre', m.nombre, 'parte', x.parte::text) ORDER BY m.rol, m.nombre)
                         FROM (SELECT v.miembro_id, sum(${enPesos(sql`v.parte`)}) AS parte
                                 FROM vw_producto_parte v JOIN producto p ON p.perfil_id = v.perfil_id AND p.id = v.producto_id
                                WHERE v.perfil_id = ${perfilId} AND p.tipo_producto = 'Deuda' AND ${moneda} = h.moneda GROUP BY v.miembro_id) x
                         JOIN miembro m ON m.perfil_id = ${perfilId} AND m.id = x.miembro_id), '[]') AS miembros
        FROM (SELECT ${moneda} AS moneda, sum(${enPesos(sql`d.saldo_pendiente`)}) AS hogar
                FROM deuda d JOIN producto p ON p.perfil_id = d.perfil_id AND p.id = d.id
               WHERE d.perfil_id = ${perfilId} GROUP BY 1) h
       ORDER BY h.moneda`;
  };
  const [dolares] = (await db.execute(sql`SELECT 1 AS hay FROM producto WHERE perfil_id = ${perfilId} AND tipo_producto = 'Deuda' AND moneda = 'USD' LIMIT 1`)) as unknown as { hay: number }[];
  const totales = (await db.execute(consulta(!dolares || tipoCambio !== null))) as unknown as TotalDeudas[];
  return { totales: [...totales], tipoCambio: dolares ? tipoCambio : null };
}

export interface MovimientoDeuda {
  id: string;
  clase: "pago" | "cargo";
  fecha: string;
  /** Lo que queda después de lo que se haya deshecho, en la moneda de la deuda. */
  monto: string;
  detalle: string | null;
  soloReferencia: boolean;
}

/** HU-05. */
export async function detalleDeuda(db: Db, perfilId: string, id: string, hoy: string) {
  if (!esUuid(id)) return null;
  const [fila] = await db
    .select({
      deuda,
      moneda: producto.moneda,
      estado: producto.estado,
      contraparte: contraparte.nombre,
      costo: vwDeudaCosto.costo,
      disponible: sql<string | null>`(${deuda.limiteCredito} - ${deuda.saldoPendiente})::text`,
      proximoPago: sql<string | null>`sif.proxima_fecha_pago(deuda, ${hoy}::date)::text`,
      ultimoCorte: sql<string | null>`sif.corte_anterior(deuda, ${hoy}::date)::text`,
      proximoCorte: sql<string | null>`sif.corte_siguiente(deuda, ${hoy}::date)::text`,
    })
    .from(deuda)
    .innerJoin(producto, and(eq(producto.perfilId, deuda.perfilId), eq(producto.id, deuda.id)))
    .innerJoin(contraparte, and(eq(contraparte.perfilId, deuda.perfilId), eq(contraparte.id, deuda.contraparteId)))
    .innerJoin(vwDeudaCosto, and(eq(vwDeudaCosto.perfilId, deuda.perfilId), eq(vwDeudaCosto.deudaId, deuda.id)))
    .where(and(eq(deuda.perfilId, perfilId), eq(deuda.id, id)));
  if (!fila) return null;
  const historial = (await db.execute(sql`
    SELECT * FROM (
      SELECT t.id::text, CASE t.tipo WHEN 'Transferencia' THEN 'pago' ELSE 'cargo' END AS clase, t.fecha_real::text AS fecha, t.solo_referencia AS "soloReferencia", t.fecha_registro,
             CASE t.tipo WHEN 'Transferencia' THEN s.nombre ELSE c.nombre END AS detalle,
             (COALESCE(t.monto_destino, t.monto_real) - COALESCE((SELECT sum(r.monto_real) FROM transaccion r
                WHERE r.perfil_id = t.perfil_id AND r.transaccion_revertida_id = t.id AND r.estado_transaccion = 'Confirmada'), 0))::text AS monto
        FROM transaccion t
        LEFT JOIN vw_producto_saldo s ON s.perfil_id = t.perfil_id AND s.producto_id = t.producto_origen_id
        LEFT JOIN categoria c  ON c.perfil_id = t.perfil_id AND c.id = t.categoria_id
        LEFT JOIN categoria cp ON cp.perfil_id = c.perfil_id AND cp.id = c.categoria_padre_id
       WHERE t.perfil_id = ${perfilId} AND t.estado_transaccion = 'Confirmada' AND t.transaccion_revertida_id IS NULL
         AND ((t.tipo = 'Transferencia' AND t.producto_destino_id = ${id}::uuid)
           OR (t.tipo = 'Gasto' AND t.producto_origen_id = ${id}::uuid AND 'comisiones' IN (c.clave_base, cp.clave_base)))) x
     WHERE x.monto::numeric > 0 ORDER BY x.fecha DESC, x.fecha_registro DESC, x.id`)) as unknown as MovimientoDeuda[];
  const cargos = [...historial].filter((m) => m.clase === "cargo");
  const suma = cargos.filter((c) => !c.soloReferencia).reduce((s, c) => s + aEntero(c.monto), 0n);
  return {
    ...fila,
    titulares: await titularesDe(db, perfilId, id),
    pagos: [...historial].filter((m) => m.clase === "pago"),
    cargos,
    /** En una tarjeta, lo que han costado los intereses y comisiones registrados. */
    totalCargos: deEntero(suma),
  };
}
export type DetalleDeuda = NonNullable<Awaited<ReturnType<typeof detalleDeuda>>>;
