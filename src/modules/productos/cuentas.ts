/**
 * Cuentas (EP-3 HU-01 a HU-04). El saldo nunca se escribe aquí: nace en 0 y el inicial es un Ajuste (D2).
 * La base cuida nombres (SIFP7), titulares (SIFP2, SIFP3) y el ciclo de vida (SIFP8, SIFP9, SIFPA).
 */
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { apartado, cuenta, miembro, producto, productoTitular, tarjeta, transaccion } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { esCero, esNegativo, leerMonto, sinSigno } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { exigirFechaPasada } from "@/lib/fechas";
import { esUuid, obligatorio } from "@/lib/texto";
import { registrarTransaccion } from "@/modules/transacciones/confirmarTransaccion";
import { guardarTitulares, prepararTitulares } from "./titulares";

export type TipoCuenta = (typeof cuenta.$inferSelect)["tipoCuenta"];
export const TIPOS_CUENTA: Record<TipoCuenta, string> = { Bancaria: "Bancaria", BilleteraDigital: "Billetera digital", Efectivo: "Efectivo" };

/** Bloquea el producto y comprueba que exista y sea del tipo esperado. */
export async function obtenerProducto(db: Db, perfilId: string, id: string, tipos: (typeof producto.$inferSelect)["tipoProducto"][]) {
  const [fila] = esUuid(id)
    ? await db.select().from(producto).where(and(eq(producto.perfilId, perfilId), eq(producto.id, id), inArray(producto.tipoProducto, tipos))).for("update")
    : [];
  if (!fila) throw new ErrorSif(`${tipos[0] === "Cuenta" ? "Esa cuenta" : "Ese apartado"} no existe en tu perfil.`);
  return fila;
}

export interface NuevaCuenta {
  nombre: string;
  tipoCuenta: string;
  institucionId?: string;
  moneda: string;
  titulares: Record<string, string>;
  saldoInicial: string;
  fechaSaldo: string;
}

function institucionDe(tipo: TipoCuenta, institucionId: string | undefined): string | null {
  if (tipo === "Efectivo") return null;
  if (!institucionId || !esUuid(institucionId)) throw new ErrorSif("Elige la institución donde está la cuenta.");
  return institucionId;
}

/** HU-01. */
export async function crearCuenta(db: Db, perfilId: string, datos: NuevaCuenta, hoy: string): Promise<string> {
  const nombre = obligatorio(datos.nombre, "el nombre de la cuenta", 60);
  if (!(datos.tipoCuenta in TIPOS_CUENTA)) throw new ErrorSif("Elige el tipo de cuenta.");
  const tipoCuenta = datos.tipoCuenta as TipoCuenta;
  if (datos.moneda !== "MXN" && datos.moneda !== "USD") throw new ErrorSif("Elige la moneda de la cuenta.");
  const saldo = leerMonto(datos.saldoInicial.trim() || "0", "el saldo inicial", { negativo: true });
  const institucionFinancieraId = institucionDe(tipoCuenta, datos.institucionId);
  const { titularidad, filas } = await prepararTitulares(db, perfilId, datos.titulares);

  const [p] = await db.insert(producto).values({ perfilId, tipoProducto: "Cuenta", moneda: datos.moneda, titularidad }).returning({ id: producto.id });
  const id = p!.id;
  await db.insert(cuenta).values({ id, perfilId, nombre, tipoCuenta, institucionFinancieraId });
  await guardarTitulares(db, perfilId, id, filas);
  if (!esCero(saldo)) {
    await registrarTransaccion(db, {
      perfilId,
      estadoTransaccion: "Confirmada",
      tipo: "Ajuste",
      moneda: datos.moneda,
      [esNegativo(saldo) ? "productoOrigenId" : "productoDestinoId"]: id,
      montoReal: sinSigno(saldo),
      fechaReal: exigirFechaPasada(datos.fechaSaldo, hoy),
      notas: "Saldo inicial",
    });
  }
  return id;
}

/** HU-02. Cambiar titulares corrige un error de captura: no tiene vigencia y queda en la bitácora (P-15). */
export async function editarCuenta(db: Db, perfilId: string, id: string, datos: Pick<NuevaCuenta, "nombre" | "institucionId" | "titulares">): Promise<void> {
  const p = await obtenerProducto(db, perfilId, id, ["Cuenta"]);
  if (p.estado !== "Activo") throw new ErrorSif("Reactiva la cuenta antes de editarla.");
  const [c] = await db.select({ tipo: cuenta.tipoCuenta }).from(cuenta).where(eq(cuenta.id, id));
  const { titularidad, filas } = await prepararTitulares(db, perfilId, datos.titulares);
  await db
    .update(cuenta)
    .set({ nombre: obligatorio(datos.nombre, "el nombre de la cuenta", 60), institucionFinancieraId: institucionDe(c!.tipo, datos.institucionId) })
    .where(and(eq(cuenta.perfilId, perfilId), eq(cuenta.id, id)));
  const actuales = await db
    .select({ miembroId: productoTitular.miembroId, porcentaje: productoTitular.porcentaje })
    .from(productoTitular)
    .where(and(eq(productoTitular.perfilId, perfilId), eq(productoTitular.productoId, id)));
  const firma = (t: typeof filas) => t.map((f) => `${f.miembroId}:${f.porcentaje}`).sort().join();
  if (firma(actuales) === firma(filas)) return; // sin cambios no se reemplazan, para no ensuciar la bitácora
  // Un apartado hereda la titularidad de su cuenta.
  await db
    .update(producto)
    .set({ titularidad })
    .where(and(eq(producto.perfilId, perfilId), sql`(${producto.id} = ${id} OR ${producto.id} IN (SELECT a.id FROM apartado a WHERE a.perfil_id = ${perfilId} AND a.cuenta_padre_id = ${id}))`));
  await guardarTitulares(db, perfilId, id, filas);
}

export interface Rendimiento {
  genera: boolean;
  tasa?: string;
  modelo?: string;
  periodicidad?: string;
  base?: string;
}

type ModeloRendimiento = (typeof cuenta.$inferSelect)["modeloGeneracionRendimiento"];
type Periodicidad = NonNullable<(typeof cuenta.$inferSelect)["periodicidadPagoRendimiento"]>;
type BaseCalculo = NonNullable<(typeof cuenta.$inferSelect)["baseCalculoRendimiento"]>;
export const MODELOS: Record<Exclude<ModeloRendimiento, "NoAplica">, string> = {
  SaldoTotalCuenta: "Todo el saldo de la cuenta",
  SaldoDisponible: "Solo el saldo disponible",
  ApartadosIndividuales: "Cada apartado por separado",
};
export const PERIODICIDADES: Record<Periodicidad, string> = { Diaria: "Diario", Semanal: "Semanal", Mensual: "Mensual", Otro: "Otro" };
export const BASES: Record<BaseCalculo, string> = { SaldoActual: "Saldo del día", SaldoPromedio: "Saldo promedio" };

/** HU-04: solo guarda las condiciones; SIF no calcula el rendimiento en el MVP. */
export async function configurarRendimiento(db: Db, perfilId: string, id: string, datos: Rendimiento): Promise<void> {
  const p = await obtenerProducto(db, perfilId, id, ["Cuenta"]);
  if (p.estado !== "Activo") throw new ErrorSif("Reactiva la cuenta antes de editarla.");
  let valores: Partial<typeof cuenta.$inferInsert> = {
    generaRendimiento: false, tasa: null, modeloGeneracionRendimiento: "NoAplica", periodicidadPagoRendimiento: null, baseCalculoRendimiento: null,
  };
  if (datos.genera) {
    const tasa = leerMonto(datos.tasa ?? "", "la tasa anual", { decimales: 6 });
    if (esCero(tasa) || tasa.split(".")[0]!.replace(/^0+/, "").length > 3) throw new ErrorSif("La tasa anual debe ser mayor que 0 y menor que 1,000 %.");
    if (!datos.modelo || !(datos.modelo in MODELOS)) throw new ErrorSif("Elige sobre qué saldo se paga el rendimiento.");
    if (!datos.periodicidad || !(datos.periodicidad in PERIODICIDADES)) throw new ErrorSif("Elige cada cuándo se paga el rendimiento.");
    if (!datos.base || !(datos.base in BASES)) throw new ErrorSif("Elige con qué saldo se calcula el rendimiento.");
    valores = {
      generaRendimiento: true,
      tasa,
      modeloGeneracionRendimiento: datos.modelo as ModeloRendimiento,
      periodicidadPagoRendimiento: datos.periodicidad as Periodicidad,
      baseCalculoRendimiento: datos.base as BaseCalculo,
    };
  }
  await db.update(cuenta).set(valores).where(and(eq(cuenta.perfilId, perfilId), eq(cuenta.id, id)));
}

/** HU-03 para una cuenta o un apartado. Con saldo o con apartados activos la base lo rechaza (P-09). */
export async function desactivarProducto(db: Db, perfilId: string, id: string): Promise<void> {
  await obtenerProducto(db, perfilId, id, ["Cuenta", "Apartado"]);
  await db.update(producto).set({ estado: "Inactivo" }).where(and(eq(producto.perfilId, perfilId), eq(producto.id, id)));
  await db
    .update(tarjeta)
    .set({ estado: "Inactivo" })
    .where(and(eq(tarjeta.perfilId, perfilId), eq(tarjeta.productoId, id), eq(tarjeta.estado, "Activo")));
}

/** HU-03. Las tarjetas de la cuenta se reactivan una por una. */
export async function reactivarProducto(db: Db, perfilId: string, id: string): Promise<void> {
  await obtenerProducto(db, perfilId, id, ["Cuenta", "Apartado"]);
  const inactivos = await db
    .select({ nombre: miembro.nombre })
    .from(productoTitular)
    .innerJoin(miembro, and(eq(miembro.perfilId, productoTitular.perfilId), eq(miembro.id, productoTitular.miembroId)))
    .where(and(eq(productoTitular.perfilId, perfilId), eq(productoTitular.productoId, id), eq(miembro.estado, "Inactivo")));
  if (inactivos.length > 0) throw new ErrorSif(`Primero reactiva como miembro a ${inactivos.map((m) => m.nombre).join(" y ")}, que es titular de esta cuenta.`);
  await db.update(producto).set({ estado: "Activo" }).where(and(eq(producto.perfilId, perfilId), eq(producto.id, id)));
}

/** Movimientos planeados que usan la cuenta o sus apartados (HU-03: se muestran antes de desactivar). */
export async function planeadasPendientes(db: Db, perfilId: string, cuentaId: string) {
  const suyos = sql`(SELECT ${cuentaId}::uuid UNION ALL SELECT a.id FROM ${apartado} a WHERE a.perfil_id = ${perfilId} AND a.cuenta_padre_id = ${cuentaId})`;
  return db
    .select({ id: transaccion.id, tipo: transaccion.tipo, fecha: transaccion.fechaEsperada, monto: transaccion.montoEsperado, moneda: transaccion.moneda })
    .from(transaccion)
    .where(
      and(
        eq(transaccion.perfilId, perfilId),
        eq(transaccion.estadoTransaccion, "Planeada"),
        or(sql`${transaccion.productoOrigenId} IN ${suyos}`, sql`${transaccion.productoDestinoId} IN ${suyos}`),
      ),
    )
    .orderBy(transaccion.fechaEsperada);
}
