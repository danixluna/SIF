/**
 * Inversiones (EP-3 HU-08 y HU-09). El capital lo mueven las compras y las ventas, y el valor, además, los ajustes de
 * mercado: todo en la base al confirmar (D2, P1-13). SIF no calcula rendimientos en el MVP: el implícito es valor − capital.
 */
import { and, eq, sql } from "drizzle-orm";
import { categoria, institucionFinanciera, inversion, producto } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { leerMonto } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { exigirFechaPasada } from "@/lib/fechas";
import { esUuid, obligatorio } from "@/lib/texto";
import { registrarTransaccion } from "@/modules/transacciones/confirmarTransaccion";
import { leerMontoPositivo, registrarMovimiento } from "@/modules/transacciones/movimientos";
import { cuadrarSaldo } from "./cuadrar";
import { obtenerProducto } from "./cuentas";
import { cambiarTitulares, guardarTitulares, prepararTitulares, titularesDe } from "./titulares";

export const TIPOS_INVERSION: Record<(typeof inversion.$inferSelect)["tipo"], string> = {
  CETES: "CETES",
  Pagare: "Pagaré",
  FondoInversion: "Fondo de inversión",
  Acciones: "Acciones",
  ETF: "ETF",
  Criptomonedas: "Criptomonedas",
  Otro: "Otro",
};
/** El Domain no define los valores de estos dos; son una propuesta (docs/dominio/README.md). */
export const LIQUIDEZ = { Inmediata: "Inmediata: lo retiro cuando quiera", Dias: "En unos días", Vencimiento: "Hasta que venza", Baja: "Difícil de vender" } as const;
export const RIESGOS = { Bajo: "Bajo", Medio: "Medio", Alto: "Alto" } as const;

export interface DatosInversion {
  nombre: string;
  institucionId?: string;
  liquidez?: string;
  riesgo?: string;
  titulares: Record<string, string>;
}
export interface NuevaInversion extends DatosInversion {
  tipo: string;
  moneda: string;
  /** "tenia": ya la tenía; "compro": sale de una cuenta. */
  modo: string;
  /** Lo que puso. */
  capital: string;
  /** Ya la tenía: lo que vale en esa fecha. */
  valor?: string;
  fecha: string;
  /** La compra: de qué cuenta sale y, si es de otra moneda, cuánto salió. */
  cuentaId?: string;
  salio?: string;
}

async function limpiar(db: Db, d: DatosInversion) {
  const deLista = (valor: string | undefined, lista: object) => {
    if (valor && !Object.hasOwn(lista, valor)) throw new ErrorSif("Elige una opción de la lista.");
    return valor || null;
  };
  if (d.institucionId && !esUuid(d.institucionId)) throw new ErrorSif("Elige la institución de la lista.");
  return {
    nombre: obligatorio(d.nombre, "el nombre de la inversión", 60),
    institucionFinancieraId: d.institucionId || null,
    liquidez: deLista(d.liquidez, LIQUIDEZ),
    nivelRiesgo: deLista(d.riesgo, RIESGOS),
  };
}

/** HU-08. Devuelve su Id y, si la compra dejó en negativo el disponible de la cuenta, un aviso. */
export async function crearInversion(db: Db, perfilId: string, datos: NuevaInversion, hoy: string): Promise<{ id: string; aviso?: string }> {
  const limpios = await limpiar(db, datos);
  if (!Object.hasOwn(TIPOS_INVERSION, datos.tipo)) throw new ErrorSif("Elige el tipo de inversión.");
  if (datos.moneda !== "MXN" && datos.moneda !== "USD") throw new ErrorSif("Elige la moneda de la inversión.");
  if (datos.modo !== "tenia" && datos.modo !== "compro") throw new ErrorSif("Elige si ya la tenías o la compras ahora.");
  const { titularidad, filas } = await prepararTitulares(db, perfilId, datos.titulares);
  const capital = leerMontoPositivo(datos.capital, datos.modo === "tenia" ? "lo que has puesto" : "el monto de la compra");

  const [p] = await db.insert(producto).values({ perfilId, tipoProducto: "Inversion", moneda: datos.moneda, titularidad }).returning({ id: producto.id });
  const id = p!.id;
  const tipo = datos.tipo as keyof typeof TIPOS_INVERSION;
  // Si ya la tenía, el capital se captura: no se deduce del valor. En una compra lo suma la transferencia.
  await db.insert(inversion).values({ id, perfilId, tipo, ...limpios, capitalInvertido: datos.modo === "tenia" ? capital : "0" });
  await guardarTitulares(db, perfilId, id, filas);

  if (datos.modo === "tenia") {
    await registrarTransaccion(db, {
      perfilId,
      estadoTransaccion: "Confirmada",
      tipo: "Ajuste",
      moneda: datos.moneda,
      productoDestinoId: id,
      montoReal: leerMontoPositivo(datos.valor ?? "", "lo que vale"),
      fechaReal: exigirFechaPasada(datos.fecha, hoy),
      notas: "Valor inicial",
    });
    return { id };
  }
  const [c] = await db.select({ id: categoria.id }).from(categoria).where(and(eq(categoria.perfilId, perfilId), eq(categoria.claveBase, "inversion")));
  const [cuenta] = datos.cuentaId && esUuid(datos.cuentaId) ? await db.select({ moneda: producto.moneda }).from(producto).where(and(eq(producto.perfilId, perfilId), eq(producto.id, datos.cuentaId))) : [];
  const otraMoneda = cuenta !== undefined && cuenta.moneda !== datos.moneda;
  const { aviso } = await registrarMovimiento(
    db,
    perfilId,
    { tipo: "Transferencia", productoId: datos.cuentaId ?? "", destinoId: id, monto: otraMoneda ? (datos.salio ?? "") : capital, montoDestino: otraMoneda ? capital : undefined, fecha: datos.fecha, categoriaId: c!.id },
    hoy,
  );
  return { id, aviso };
}

/** El capital y el valor no se editan: cambian con movimientos. */
export async function editarInversion(db: Db, perfilId: string, id: string, datos: DatosInversion): Promise<void> {
  const p = await obtenerProducto(db, perfilId, id, ["Inversion"]);
  if (p.estado !== "Activo") throw new ErrorSif("Reactiva la inversión antes de editarla.");
  await db.update(inversion).set(await limpiar(db, datos)).where(and(eq(inversion.perfilId, perfilId), eq(inversion.id, id)));
  await cambiarTitulares(db, perfilId, id, datos.titulares);
}

/** HU-09: un Ajuste por la diferencia. Si vale lo mismo, solo avanza la fecha de valuación. */
export async function valuarInversion(db: Db, perfilId: string, id: string, datos: { valor: string; fecha: string }, hoy: string) {
  const p = await obtenerProducto(db, perfilId, id, ["Inversion"]);
  if (p.estado !== "Activo") throw new ErrorSif("Reactiva la inversión antes de cambiar su valor.");
  const [actual] = await db.select({ fecha: inversion.fechaValuacion }).from(inversion).where(and(eq(inversion.perfilId, perfilId), eq(inversion.id, id)));
  leerMonto(datos.valor, "el valor");
  const fecha = exigirFechaPasada(datos.fecha, hoy);
  // Una valuación anterior a la última ya registrada movería también el valor de hoy.
  if (actual!.fecha && fecha < actual!.fecha) throw new ErrorSif("Ya registraste un valor de una fecha posterior. Si ese está mal, corrige su ajuste en los movimientos.");
  const ajuste = await cuadrarSaldo(db, perfilId, id, { saldoReal: datos.valor, fecha, nota: "Actualización del valor" }, hoy);
  if (!ajuste) await db.execute(sql`SELECT sif.confirmar_valuacion(${perfilId}::uuid, ${id}::uuid, ${fecha}::date)`);
  return ajuste;
}

export async function detalleInversion(db: Db, perfilId: string, id: string) {
  if (!esUuid(id)) return null;
  const [fila] = await db
    .select({ inversion, moneda: producto.moneda, estado: producto.estado, institucion: institucionFinanciera.nombre, rendimiento: sql<string>`(${inversion.valorActual} - ${inversion.capitalInvertido})::text` })
    .from(inversion)
    .innerJoin(producto, and(eq(producto.perfilId, inversion.perfilId), eq(producto.id, inversion.id)))
    .leftJoin(institucionFinanciera, eq(institucionFinanciera.id, inversion.institucionFinancieraId))
    .where(and(eq(inversion.perfilId, perfilId), eq(inversion.id, id)));
  return fila ? { ...fila, titulares: await titularesDe(db, perfilId, id) } : null;
}
