/**
 * Un "mundo" es un perfil con al menos un registro en cada tabla con perfil_id (el "Dado" de CP-80).
 * FILAS dice cómo se arma una fila nueva y válida de cada tabla; con las mismas fábricas se crea el mundo
 * y se arman los casos de CP-80, así que una tabla nueva solo se describe aquí una vez.
 */
import { randomInt, randomUUID } from "node:crypto";
import { crearPerfil, type Perfil, type Sql } from "./ayudantes";

export type Fila = Record<string, unknown>;

/** Ids de los registros de un perfil. Los "…Libre" aún no tienen la fila hija que los usaría. */
export type Ids = Record<
  | "perfil" | "miembro" | "miembroLibre" | "contraparte" | "etiqueta" | "etiquetaLibre" | "dependiente"
  | "catGasto" | "catIngreso" | "catTransferencia"
  | "cuenta" | "apartado" | "inversion" | "deuda"
  | "cuentaLibre" | "apartadoLibre" | "inversionLibre" | "deudaLibre"
  | "tarjeta" | "estadoCuenta" | "servicio" | "nomina" | "recibo" | "meta" | "presupuesto" | "concepto"
  | "regla" | "corte" | "planeada" | "gasto" | "gastoRevertido" | "gastoTarjeta" | "compraMeses" | "reversion" | "cuentaPorCobrar"
  | "snapshot" | "snapshotLibre",
  string
>;

export interface Mundo {
  p: Perfil;
  ids: Ids;
}

/** Transacción Planeada; los casos cambian el tipo y los vínculos con `mas`. */
const planeada = (m: Ids): Fila => ({
  id: randomUUID(), perfil_id: m.perfil, estado_transaccion: "Planeada", tipo: "Gasto", moneda: "MXN",
  fecha_esperada: "2027-01-20", monto_esperado: "100", producto_origen_id: m.cuenta, categoria_id: m.catGasto,
  ambito: "Individual", responsable_miembro_id: m.miembro,
});

/** Ajuste Confirmado de 10 que revierte una parte del gasto con cuenta por cobrar. */
const reversion = (m: Ids): Fila => ({
  id: randomUUID(), perfil_id: m.perfil, estado_transaccion: "Confirmada", tipo: "Ajuste", moneda: "MXN",
  fecha_real: "2027-01-15", monto_real: "10", producto_destino_id: m.cuenta, transaccion_revertida_id: m.gasto,
});

const producto = (tipo: string) => (m: Ids): Fila => ({
  id: randomUUID(), perfil_id: m.perfil, tipo_producto: tipo, moneda: "MXN", titularidad: "Individual",
});

/** Una fila nueva y válida por tabla: se puede insertar en un mundo ya creado sin chocar con sus registros. */
export const FILAS: Record<string, (m: Ids) => Fila> = {
  miembro: (m) => ({ id: randomUUID(), perfil_id: m.perfil, nombre: "C", rol: "Otro" }),
  contraparte: (m) => ({ id: randomUUID(), perfil_id: m.perfil, nombre: `Banco ${randomUUID()}`, tipo: "Empresa" }),
  categoria: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, nombre: `Sub ${randomUUID()}`, categoria_padre_id: m.catGasto, aplica_gasto: true,
  }),
  etiqueta: (m) => ({ id: randomUUID(), perfil_id: m.perfil, nombre: `Etiqueta ${randomUUID()}` }),
  tipo_cambio: (m) => ({ id: randomUUID(), perfil_id: m.perfil, fecha: "2027-02-01", mxn_por_usd: "17" }),
  producto: producto("Apartado"), // el único tipo que no necesita titulares propios
  producto_titular: (m) => ({ producto_id: m.cuenta, miembro_id: m.miembroLibre, perfil_id: m.perfil, porcentaje: "50" }),
  cuenta: (m) => ({ id: m.cuentaLibre, perfil_id: m.perfil, nombre: `Cuenta ${randomUUID()}`, tipo_cuenta: "Efectivo" }),
  apartado: (m) => ({ id: m.apartadoLibre, perfil_id: m.perfil, cuenta_padre_id: m.cuenta, nombre: `Viaje ${randomUUID()}` }),
  inversion: (m) => ({ id: m.inversionLibre, perfil_id: m.perfil, nombre: `CETES ${randomUUID()}`, tipo: "CETES" }),
  deuda: (m) => ({
    id: m.deudaLibre, perfil_id: m.perfil, contraparte_id: m.contraparte, nombre: `TDC ${randomUUID()}`, tipo: "TarjetaCredito", monto_original: "0",
  }),
  tarjeta: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, producto_id: m.cuenta, titular_miembro_id: m.miembro,
    tipo_tarjeta: "Debito", modalidad: "Fisica", terminacion: String(randomInt(1, 10_000)).padStart(4, "0"),
  }),
  estado_cuenta_tarjeta: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, deuda_id: m.deuda, fecha_inicio_periodo: "2027-02-01", fecha_corte: "2027-02-28",
    fecha_limite_pago: "2027-03-20", saldo_al_corte: "0", pago_minimo_sugerido: "0", pago_minimo: "0",
  }),
  aviso_estado_cuenta: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, estado_cuenta_tarjeta_id: m.estadoCuenta, tipo_aviso: "Vencido", falta_minimo: "0",
  }),
  compra_meses: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, deuda_id: m.deuda, descripcion: "Pantalla", monto_total: "100", meses: 3, fecha: "2027-01-14",
  }),
  compra_meses_mensualidad: (m) => ({ compra_meses_id: m.compraMeses, numero: 2, perfil_id: m.perfil, fecha_corte: "2027-02-28", monto: "33.33" }),
  servicio: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, proveedor_id: m.contraparte, producto_id: m.cuenta, categoria_id: m.catGasto, nombre: `Internet ${randomUUID()}`, tipo: "Internet",
    fecha_pago: "2027-01-15", periodicidad: "Mensual", importe_actual: "549", necesidad: "Importante",
    ambito_predeterminado: "Individual", miembro_predeterminado_id: m.miembro,
  }),
  dependiente: (m) => ({ id: randomUUID(), perfil_id: m.perfil, nombre: "Michi", tipo: "Animal" }),
  gasto_estimado_dependiente: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, dependiente_id: m.dependiente, nombre: "Croquetas", importe_esperado: "300",
    periodicidad: "Mensual", categoria_id: m.catGasto,
  }),
  nomina: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, miembro_id: m.miembro, empleador_id: m.contraparte, periodicidad: "Quincenal",
    cuenta_deposito_id: m.cuenta,
  }),
  recibo_nomina: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, nomina_id: m.nomina, fecha: "2027-01-15", neto_calculado: "9000", neto_pagado: "9000",
  }),
  recibo_nomina_concepto: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, recibo_nomina_id: m.recibo, naturaleza: "Percepcion", concepto: "Sueldo", monto: "9000",
  }),
  meta_financiera: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, miembro_id: m.miembro, nombre: "Viaje", monto_objetivo: "5000",
    destino_producto_id: m.cuenta, estrategia_aportacion: "Libre",
  }),
  presupuesto: (m) => ({ id: randomUUID(), perfil_id: m.perfil, periodo: "2027-02" }),
  concepto_presupuestal: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, presupuesto_id: m.presupuesto, nombre: "Gasolina", tipo: "GastoOperativo",
    categoria_id: m.catGasto, miembro_id: m.miembro, monto_esperado: "500",
  }),
  regla_reparto: (m) => ({ id: randomUUID(), perfil_id: m.perfil, vigente_desde: "2027-02-01" }),
  regla_reparto_miembro: (m) => ({ regla_reparto_id: m.regla, miembro_id: m.miembroLibre, perfil_id: m.perfil, porcentaje: "0" }),
  corte_liquidacion: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, fecha_inicio: "2027-02-01", fecha_fin: "2027-02-28", estado: "Cerrado",
  }),
  transaccion: planeada,
  transaccion_reparto: (m) => ({ transaccion_id: m.planeada, miembro_id: m.miembroLibre, perfil_id: m.perfil, porcentaje: "0" }),
  transaccion_etiqueta: (m) => ({ transaccion_id: m.planeada, etiqueta_id: m.etiquetaLibre, perfil_id: m.perfil }),
  adjunto: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, transaccion_id: m.planeada, nombre_archivo: "ticket.pdf",
    tipo_contenido: "application/pdf", tamano_bytes: 10, ruta_almacenamiento: "x/ticket.pdf",
  }),
  cuenta_por_cobrar: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, transaccion_id: m.planeada, contraparte_id: m.contraparte, monto: "50",
  }),
  cuenta_por_cobrar_ajuste: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, cuenta_por_cobrar_id: m.cuentaPorCobrar, transaccion_reversion_id: m.reversion,
    monto: "1", fecha: "2027-01-15",
  }),
  corte_liquidacion_miembro: (m) => ({
    corte_liquidacion_id: m.corte, miembro_id: m.miembroLibre, perfil_id: m.perfil, saldo_neto: "0",
  }),
  corte_obligacion: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, corte_liquidacion_id: m.corte, deudor_miembro_id: m.miembro,
    acreedor_miembro_id: m.miembroLibre, monto: "10", transaccion_id: m.planeada,
  }),
  snapshot_financiero: (m) => ({
    id: randomUUID(), perfil_id: m.perfil, fecha_snapshot: "2027-02-01", saldo_total_cuentas: "0", saldo_disponible: "0",
    saldo_total_apartados: "0", valor_total_inversiones: "0", saldo_total_deudas: "0", total_ingresos_dia: "0",
    total_gastos_dia: "0", total_transferencias_dia: "0", patrimonio_financiero: "0",
  }),
  snapshot_miembro_detalle: (m) => ({
    snapshot_id: m.snapshotLibre, miembro_id: m.miembro, perfil_id: m.perfil, patrimonio_financiero: "0",
    total_ingresos_dia: "0", total_gastos_dia: "0", saldo_por_cobrar: "0",
  }),
  snapshot_cuenta_detalle: (m) => ({ snapshot_id: m.snapshotLibre, cuenta_id: m.cuenta, perfil_id: m.perfil, saldo: "0" }),
  snapshot_apartado_detalle: (m) => ({ snapshot_id: m.snapshotLibre, apartado_id: m.apartado, perfil_id: m.perfil, saldo: "0" }),
  snapshot_inversion_detalle: (m) => ({ snapshot_id: m.snapshotLibre, inversion_id: m.inversion, perfil_id: m.perfil, valor_actual: "0" }),
  snapshot_deuda_detalle: (m) => ({ snapshot_id: m.snapshotLibre, deuda_id: m.deuda, perfil_id: m.perfil, saldo_pendiente: "0" }),
  snapshot_meta_financiera_detalle: (m) => ({
    snapshot_id: m.snapshotLibre, meta_financiera_id: m.meta, perfil_id: m.perfil, monto_acumulado: "0", porcentaje_avance: "0",
  }),
};

export async function insertar(sql: Sql, tabla: string, fila: Fila) {
  await sql`INSERT INTO ${sql(tabla)} ${sql(fila)}`;
}

/** Crea un perfil con registros en todas las tablas. Todo en una transacción: también pasan los triggers diferidos. */
export async function crearMundo(sql: Sql): Promise<Mundo> {
  const p = await crearPerfil(sql);
  const m = {
    perfil: p.perfilId, miembro: p.a, miembroLibre: p.b,
    catGasto: await p.categoria("Alimentación"), catIngreso: await p.categoria("Nómina"), catTransferencia: await p.categoria("Ahorro"),
  } as Ids;

  await sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    /** Inserta una fila de la fábrica y guarda su Id, si se pide. */
    const alta = async (tabla: string, clave?: keyof Ids, cambios: Fila = {}) => {
      const fila = { ...FILAS[tabla]!(m), ...cambios };
      await insertar(t, tabla, fila);
      if (clave) m[clave] = fila.id as string;
    };

    await alta("contraparte", "contraparte");
    await alta("categoria");
    await alta("etiqueta", "etiqueta");
    await alta("etiqueta", "etiquetaLibre");
    await alta("dependiente", "dependiente");
    await alta("tipo_cambio", undefined, { fecha: "2027-01-01" });

    // Dos productos de cada tipo: uno con su fila de subtipo y otro "libre".
    for (const [tipo, clave] of [["Cuenta", "cuenta"], ["Apartado", "apartado"], ["Inversion", "inversion"], ["Deuda", "deuda"]] as const) {
      for (const destino of [clave, `${clave}Libre`] as const) {
        const fila = producto(tipo)(m);
        await insertar(t, "producto", fila);
        m[destino] = fila.id as string;
        if (tipo !== "Apartado") await alta("producto_titular", undefined, { producto_id: fila.id, miembro_id: m.miembro, porcentaje: "100" });
      }
      await alta(clave, undefined, { id: m[clave] });
    }

    await alta("tarjeta", "tarjeta", { terminacion: "0000" });
    await alta("estado_cuenta_tarjeta", "estadoCuenta", {
      fecha_inicio_periodo: "2027-01-01", fecha_corte: "2027-01-31", fecha_limite_pago: "2027-02-20",
    });
    await alta("aviso_estado_cuenta", undefined, { tipo_aviso: "PreventivoDiaLimite" });
    await alta("servicio", "servicio");
    await alta("gasto_estimado_dependiente");
    await alta("nomina", "nomina");
    await alta("recibo_nomina", "recibo");
    await alta("recibo_nomina_concepto");
    await alta("meta_financiera", "meta");
    await alta("presupuesto", "presupuesto", { periodo: "2027-01" });
    await alta("concepto_presupuestal", "concepto");
    await alta("regla_reparto", "regla", { vigente_desde: "2027-01-01" });
    await alta("regla_reparto_miembro", undefined, { miembro_id: m.miembro, porcentaje: "100" });
    await alta("corte_liquidacion", "corte", { fecha_inicio: "2027-01-01", fecha_fin: "2027-01-31" });

    // Planeada Compartida con su reparto, etiqueta y adjunto.
    await alta("transaccion", "planeada", { ambito: "Compartido", responsable_miembro_id: null });
    await alta("transaccion_reparto", undefined, { miembro_id: m.miembro, porcentaje: "100" });
    await alta("transaccion_etiqueta", undefined, { etiqueta_id: m.etiqueta });
    await alta("adjunto");

    // Gasto Confirmado con cuenta por cobrar, una reversión parcial y su ajuste.
    const confirmado = { estado_transaccion: "Confirmada", fecha_esperada: null, monto_esperado: null, fecha_real: "2027-01-14", monto_real: "100" };
    const gasto = randomUUID();
    await t`SELECT sif.permitir_hijas(${gasto})`;
    await alta("transaccion", "gasto", { ...confirmado, id: gasto });
    await alta("cuenta_por_cobrar", "cuentaPorCobrar", { transaccion_id: gasto });
    const rev = reversion(m);
    await insertar(t, "transaccion", rev);
    m.reversion = rev.id as string;
    await alta("cuenta_por_cobrar_ajuste");

    // Gasto revertido por completo y sin corregir.
    await alta("transaccion", "gastoRevertido", confirmado);
    await insertar(t, "transaccion", { ...reversion(m), transaccion_revertida_id: m.gastoRevertido, monto_real: "100" });

    // Compra a meses en la tarjeta, sin movimiento, y un gasto que podría ser otra.
    await alta("transaccion", "gastoTarjeta", { ...confirmado, producto_origen_id: m.deuda });
    await alta("compra_meses", "compraMeses");
    await alta("compra_meses_mensualidad", undefined, { numero: 1 });

    await alta("corte_liquidacion_miembro", undefined, { miembro_id: m.miembro });
    await alta("corte_obligacion");

    await alta("snapshot_financiero", "snapshot", { fecha_snapshot: "2027-01-01" });
    await alta("snapshot_financiero", "snapshotLibre", { fecha_snapshot: "2027-01-02" });
    for (const d of ["miembro", "cuenta", "apartado", "inversion", "deuda", "meta_financiera"]) {
      await alta(`snapshot_${d}_detalle`, undefined, { snapshot_id: m.snapshot });
    }
  });
  return { p, ids: m };
}

/** Datos de un Ajuste que revierte, para los casos de transaccion_revertida_id. */
export const filaReversion = reversion;
