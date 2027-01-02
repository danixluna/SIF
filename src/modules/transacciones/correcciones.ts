/**
 * Revertir (EP-10 HU-10) y corregir (HU-12) un movimiento confirmado. Nada se edita ni se borra: una reversión mueve el
 * dinero en sentido contrario y, al corregir, un movimiento nuevo toma el lugar del original. Las dos cosas se guardan
 * juntas, porque cada petición es una sola transacción de base de datos. El tope, la reversión total antes de corregir y
 * los vínculos los cuida la base (0006 y 0015).
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { adjunto, categoria, compraMeses, deuda, transaccion } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { aEntero, esCero, formatearMonto, restarMontos, type Moneda } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { exigirFechaPasada, fechaCorta } from "@/lib/fechas";
import { esUuid, opcional } from "@/lib/texto";
import { etiquetasDe, guardarEtiquetas } from "@/modules/etiquetas/etiquetas";
import { conservarMeta } from "@/modules/metas/vinculo";
import { registrarCobro } from "@/modules/reparto/porCobrar";
import { mismoReparto, repartoDe, type FilaReparto, type RepartoPropio } from "@/modules/reparto/reglas";
import { registrarTransaccion, type NuevaTransaccion } from "./confirmarTransaccion";
import { cobrosVigentes } from "./consultas";
import { MODOS, repartirDevolucion, type Modo, type Parte } from "./devolucion";
import { clasificarMovimiento, leerMontoPositivo, leerProducto, prepararMovimiento, type NuevoMovimiento } from "./movimientos";

type Fila = typeof transaccion.$inferSelect;

/** Por qué se deshace: `devuelto`, el dinero regresó de verdad; `error`, el movimiento no fue así. */
export type Caso = "devuelto" | "error";

export interface PorRevertir {
  fila: Fila;
  /** Lo que queda sin revertir, en la moneda del movimiento y, entre monedas, en la de llegada. */
  queda: string;
  quedaDestino: string | null;
  monedaDestino: Moneda | null;
  corregidoPor: string | null;
}

/** El movimiento, bloqueado, y lo que le queda por revertir. Rechaza lo que no se puede deshacer. */
async function original(db: Db, perfilId: string, id: string): Promise<PorRevertir> {
  const [fila] = esUuid(id) ? await db.select().from(transaccion).where(and(eq(transaccion.perfilId, perfilId), eq(transaccion.id, id))).for("update") : [];
  if (!fila) throw new ErrorSif("Ese movimiento no existe en tu perfil.");
  if (fila.transaccionRevertidaId) throw new ErrorSif("Este movimiento deshace a otro y no se puede deshacer ni corregir. Si fue un error, registra otra vez el movimiento original.");
  if (fila.estadoTransaccion !== "Confirmada") throw new ErrorSif("Solo se deshace o se corrige un movimiento confirmado.");
  return { fila, ...(await pendiente(db, perfilId, id)) };
}

/** Para las pantallas: igual que lo que usa el servidor al guardar. */
export async function pendiente(db: Db, perfilId: string, id: string): Promise<Omit<PorRevertir, "fila">> {
  const [r] = (await db.execute(sql`
    SELECT (o.monto_real - x.v_real)::text AS queda, (o.monto_destino - x.v_destino)::text AS "quedaDestino",
           (SELECT p.moneda FROM producto p WHERE p.perfil_id = o.perfil_id AND p.id = o.producto_destino_id) AS "monedaDestino",
           (SELECT n.id::text FROM transaccion n WHERE n.perfil_id = o.perfil_id AND n.transaccion_corregida_id = o.id AND n.estado_transaccion <> 'Anulada') AS "corregidoPor"
      FROM transaccion o
     CROSS JOIN LATERAL (
           SELECT COALESCE(sum(sif.importe_revertido(r.moneda, r.monto_real, r.monto_destino, o.moneda, 'real')), 0)    AS v_real,
                  COALESCE(sum(sif.importe_revertido(r.moneda, r.monto_real, r.monto_destino, o.moneda, 'destino')), 0) AS v_destino
             FROM transaccion r
            WHERE r.perfil_id = o.perfil_id AND r.transaccion_revertida_id = o.id AND r.estado_transaccion = 'Confirmada') x
     WHERE o.perfil_id = ${perfilId} AND o.id = ${id}::uuid`)) as unknown as Omit<PorRevertir, "fila">[];
  return r!;
}

/** Lo que le toca hoy a cada quien de un gasto: terceros y miembros. Lo que se dio por perdido ya es parte de quien pagó. */
export async function partesDelGasto(db: Db, perfilId: string, id: string): Promise<Parte[]> {
  const filas = (await db.execute(sql`
    SELECT y.* FROM (
      SELECT x.id::text, 'tercero' AS quien, k.nombre, NULL AS pago, k.nombre AS orden,
             (x.monto - COALESCE(x.monto_condonado, 0) - COALESCE((SELECT sum(j.monto) FROM cuenta_por_cobrar_ajuste j
                WHERE j.perfil_id = x.perfil_id AND j.cuenta_por_cobrar_id = x.id), 0))::text AS monto
        FROM cuenta_por_cobrar x JOIN contraparte k ON k.perfil_id = x.perfil_id AND k.id = x.contraparte_id
       WHERE x.perfil_id = ${perfilId} AND x.transaccion_id = ${id}::uuid
      UNION ALL
      SELECT m.id::text, 'miembro', m.nombre,
             (SELECT pt.porcentaje::text FROM producto_titular pt
               WHERE pt.perfil_id = g.perfil_id AND pt.miembro_id = m.id
                 AND pt.producto_id = COALESCE((SELECT a.cuenta_padre_id FROM apartado a WHERE a.perfil_id = g.perfil_id AND a.id = g.producto_origen_id), g.producto_origen_id)),
             m.rol::text || m.nombre, v.parte::text
        FROM transaccion g
        JOIN vw_transaccion_parte_miembro v ON v.perfil_id = g.perfil_id AND v.transaccion_id = g.id
        JOIN miembro m ON m.perfil_id = v.perfil_id AND m.id = v.miembro_id
       WHERE g.perfil_id = ${perfilId} AND g.id = ${id}::uuid AND g.tipo = 'Gasto') y
     WHERE y.monto::numeric > 0 ORDER BY y.quien DESC, y.orden, y.id`)) as unknown as Parte[];
  return [...filas].map(({ id, quien, nombre, monto, pago }) => ({ id, quien, nombre, monto, pago }));
}

/** Ajustes de esas cuentas capturados después del movimiento: quizá ya compensaron el error. */
export async function ajustesPosteriores(db: Db, perfilId: string, id: string) {
  const filas = await db.execute(sql`
    SELECT a.id::text, s.nombre AS cuenta, a.fecha_real::text AS fecha
      FROM transaccion t
      JOIN transaccion a ON a.perfil_id = t.perfil_id AND a.tipo = 'Ajuste' AND a.transaccion_revertida_id IS NULL AND a.id <> t.id
                        AND a.fecha_registro > t.fecha_registro AND a.fecha_real >= t.fecha_real
      JOIN vw_producto_saldo s ON s.perfil_id = a.perfil_id AND s.producto_id = COALESCE(a.producto_origen_id, a.producto_destino_id)
     WHERE t.perfil_id = ${perfilId} AND t.id = ${id}::uuid AND s.producto_id IN (t.producto_origen_id, t.producto_destino_id)
       AND a.monto_real > COALESCE((SELECT sum(r.monto_real) FROM transaccion r WHERE r.perfil_id = a.perfil_id AND r.transaccion_revertida_id = a.id), 0)
     ORDER BY a.fecha_real, a.fecha_registro`);
  return [...(filas as unknown as { id: string; cuenta: string; fecha: string }[])];
}

const VINCULOS = ["conceptoPresupuestalId", "servicioId", "dependienteId", "nominaId", "reciboNominaId", "metaFinancieraId", "sentidoMeta"] as const;
const tomar = <C extends keyof Fila>(fila: Fila, campos: readonly C[]) => Object.fromEntries(campos.map((c) => [c, fila[c]])) as Pick<Fila, C>;

interface Reversion {
  caso: Caso;
  fecha: string;
  monto: string;
  /** Entre monedas: la parte de lo que llegó que se regresa. */
  montoDestino?: string | null;
  modo?: Modo;
  manual?: Record<string, string>;
  notas: string | null;
}

/**
 * Registra la reversión: los mismos productos en sentido contrario, con lo que hereda de la original (RT-02). Un Ajuste que
 * deshace un Gasto o un Ingreso de una deuda va del mismo lado, porque ahí origen baja y destino sube lo que se debe.
 */
async function revertir(db: Db, perfilId: string, { fila: o }: PorRevertir, r: Reversion): Promise<string> {
  const tipo = o.tipo === "Transferencia" ? "Transferencia" : r.caso === "error" || o.tipo === "Ajuste" ? "Ajuste" : o.tipo === "Gasto" ? "Ingreso" : "Gasto";
  const mismoLado = tipo === "Ajuste" && o.tipo !== "Ajuste" && (await db.$count(deuda, and(eq(deuda.perfilId, perfilId), eq(deuda.id, (o.productoOrigenId ?? o.productoDestinoId)!)))) > 0;
  const fila: NuevaTransaccion = {
    perfilId,
    estadoTransaccion: "Confirmada",
    tipo,
    moneda: o.moneda,
    productoOrigenId: mismoLado ? o.productoOrigenId : o.productoDestinoId,
    productoDestinoId: mismoLado ? o.productoDestinoId : o.productoOrigenId,
    montoReal: r.monto,
    fechaReal: r.fecha,
    soloReferencia: o.soloReferencia,
    transaccionRevertidaId: o.id,
    notas: r.notas,
  };
  if (r.montoDestino) {
    // Sale de donde había llegado: el monto real es el de llegada, y el de destino, el que había salido.
    Object.assign(fila, { montoReal: r.montoDestino, montoDestino: r.monto });
    const [c] = (await db.execute(sql`
      SELECT sif.tipo_cambio_resultante(p.moneda, ${r.montoDestino}::numeric, ${r.monto}::numeric)::text AS tc
        FROM producto p WHERE p.perfil_id = ${perfilId} AND p.id = ${o.productoDestinoId}::uuid`)) as unknown as { tc: string }[];
    if (esCero(c!.tc) || c!.tc.split(".")[0]!.length > 12) throw new ErrorSif("Revisa los dos montos: el tipo de cambio que resulta no es posible.");
    fila.tipoCambioAplicado = c!.tc;
  }
  if (tipo !== "Ajuste") {
    Object.assign(fila, tomar(o, [...VINCULOS, "ambito", "responsableMiembroId", "contraparteId", "cuentaPorCobrarId", "categoriaId"]));
    if (tipo === "Ingreso") {
      const [reembolsos] = await db.select({ id: categoria.id }).from(categoria).where(and(eq(categoria.perfilId, perfilId), eq(categoria.claveBase, "reembolsos")));
      fila.categoriaId = reembolsos!.id;
    }
  }
  const partes = o.tipo === "Gasto" ? await partesDelGasto(db, perfilId, o.id) : [];
  if (partes.length < 2) return registrarTransaccion(db, fila);
  const modo = r.modo ?? "Proporcional";
  const bajas = repartirDevolucion(partes, r.monto, modo, r.manual);
  const de = (quien: Parte["quien"]) => partes.filter((p) => p.quien === quien && !esCero(bajas[p.id]!));
  return registrarTransaccion(
    db,
    { ...fila, modoRepartoReversion: modo },
    { reparto: de("miembro").map((p) => ({ miembroId: p.id, monto: bajas[p.id]! })), ajustes: de("tercero").map((p) => ({ cuentaPorCobrarId: p.id, monto: bajas[p.id]! })) },
  );
}

export interface DatosReversion {
  caso: string;
  fecha: string;
  monto: string;
  montoDestino?: string;
  modo?: string;
  manual?: Record<string, string>;
  notas?: string;
}

/** HU-10: deshace todo o una parte. */
export async function deshacerMovimiento(db: Db, perfilId: string, id: string, datos: DatosReversion, hoy: string): Promise<{ id: string; monto: string; moneda: Moneda }> {
  const o = await original(db, perfilId, id);
  const { fila } = o;
  if (esCero(o.queda)) throw new ErrorSif("Este movimiento ya se deshizo por completo.");
  if (datos.caso !== "devuelto" && datos.caso !== "error") throw new ErrorSif("Elige qué pasó.");
  const fecha = exigirFechaPasada(datos.fecha, hoy);
  if (fecha < fila.fechaReal!) throw new ErrorSif(`La fecha no puede ser anterior al movimiento, que es del ${fechaCorta(fila.fechaReal!)}.`);
  const tope = (valor: string, queda: string, moneda: Moneda) => {
    if (aEntero(valor) > aEntero(queda)) throw new ErrorSif(`Solo quedan ${formatearMonto(queda, moneda)} por deshacer.`);
    return valor;
  };
  const monto = tope(leerMontoPositivo(datos.monto, "el monto"), o.queda, fila.moneda);
  const montoDestino = o.quedaDestino === null ? null : tope(leerMontoPositivo(datos.montoDestino ?? "", "lo que se regresó de lo que había llegado"), o.quedaDestino, o.monedaDestino!);
  const modo = datos.modo || "Proporcional";
  if (!Object.hasOwn(MODOS, modo)) throw new ErrorSif("Elige cómo se reparte la devolución.");
  const reversion = await revertir(db, perfilId, o, { caso: datos.caso, fecha, monto, montoDestino, modo: modo as Modo, manual: datos.manual, notas: opcional(datos.notas, "las notas", 1000) });
  return { id: reversion, monto, moneda: fila.moneda };
}

const NOMBRE = { Gasto: "el gasto", Ingreso: "el ingreso", Transferencia: "la transferencia", Ajuste: "el ajuste" } as const;
const notaDe = (fila: Fila) => `Corrección: deshace ${fila.cuentaPorCobrarId ? "el cobro" : NOMBRE[fila.tipo]} del ${fechaCorta(fila.fechaReal!)}.`;

/** Lo que queda de un movimiento, por error de captura y con fecha de hoy: cuando se corrigió (Domain, Reversión). */
async function revertirLoQueQueda(db: Db, perfilId: string, o: PorRevertir, hoy: string): Promise<void> {
  const [sinSalida, sinLlegada] = [esCero(o.queda), o.quedaDestino === null || esCero(o.quedaDestino)];
  if (sinSalida && sinLlegada) return;
  if (o.quedaDestino !== null && sinSalida !== sinLlegada)
    throw new ErrorSif("Esta transferencia se devolvió con otro tipo de cambio y ya no se puede corregir. Si falta o sobra algo por la diferencia, cuadra la cuenta.");
  await revertir(db, perfilId, o, { caso: "error", fecha: hoy, monto: o.queda, montoDestino: o.quedaDestino, notas: notaDe(o.fila) });
}

export interface Corregido {
  id: string;
  /** `monto`: bastó con devolver la diferencia. `datos`: solo cambió lo que no mueve saldos. */
  como: "nuevo" | "monto" | "datos";
}

const igual = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);
const mismoMonto = (a: string | null | undefined, b: string | null | undefined) => (a && b ? aEntero(a) === aEntero(b) : !a && !b);
const CONTEXTO = ["categoriaId", "motivo", "motivoLibre", "tipoDecision", "necesidadPercibida", "resultadoEsperado", "notas"] as const;
const contextoDe = (f: Fila) => ({
  categoriaId: f.categoriaId ?? undefined,
  motivo: f.motivo ?? undefined,
  motivoLibre: f.motivoLibre ?? undefined,
  decision: f.tipoDecision ?? undefined,
  necesidad: f.necesidadPercibida ?? undefined,
  resultado: f.resultadoEsperado ?? undefined,
});

const comoPropio = (filas: FilaReparto[] | undefined): RepartoPropio | null =>
  filas ? { criterio: "monto" in filas[0]! ? "monto" : "porcentaje", valores: Object.fromEntries(filas.map((f) => [f.miembroId, "monto" in f ? f.monto : f.porcentaje])) } : null;

/** HU-12: el movimiento como debió ser. Los cobros de lo que deben del gasto se pasan al gasto correcto. */
export async function corregirMovimiento(db: Db, perfilId: string, id: string, datos: NuevoMovimiento, hoy: string): Promise<Corregido> {
  const o = await original(db, perfilId, id);
  const { fila } = o;
  if (o.corregidoPor) throw new ErrorSif("Este movimiento ya se corrigió. Si algo sigue mal, corrige el que tomó su lugar.");
  if (fila.cuentaPorCobrarId) return corregirCobro(db, perfilId, o, datos, hoy);
  if ((datos.tipo === "Ajuste") !== (fila.tipo === "Ajuste")) throw new ErrorSif("Un ajuste solo se corrige con otro ajuste, y un ingreso, gasto o transferencia no se corrige con un ajuste.");

  const [plan] = await db.select({ meses: compraMeses.meses }).from(compraMeses)
    .where(and(eq(compraMeses.perfilId, perfilId), eq(compraMeses.transaccionId, id), isNull(compraMeses.fechaCancelacion)));
  if (plan && fila.tipo === "Ajuste") throw new ErrorSif("Este ajuste agregó una compra a meses. Deshazlo y registra la compra otra vez desde la tarjeta.");

  const cobros = await cobrosVigentes(db, perfilId, id);
  const { fila: nueva, porCobrar, reparto, meses } = await prepararMovimiento(db, perfilId, datos, hoy);

  if (!esCero(o.queda)) {
    const antes = (await db.execute(sql`
      SELECT x.id::text, x.contraparte_id::text AS "contraparteId", x.fecha_compromiso::text AS "fechaCompromiso", x.notas,
             (x.monto - COALESCE((SELECT sum(j.monto) FROM cuenta_por_cobrar_ajuste j WHERE j.perfil_id = x.perfil_id AND j.cuenta_por_cobrar_id = x.id), 0))::text AS monto
        FROM cuenta_por_cobrar x WHERE x.perfil_id = ${perfilId} AND x.transaccion_id = ${id}::uuid`)) as unknown as { id: string; contraparteId: string; fechaCompromiso: string | null; notas: string | null; monto: string }[];
    const deuda = [...antes].filter((x) => !esCero(x.monto));
    const mismaDeuda =
      deuda.length === porCobrar.length &&
      deuda.every((x) => porCobrar.some((n) => n.de === x.id && n.contraparteId === x.contraparteId && mismoMonto(n.monto, x.monto) && igual(n.fechaCompromiso, x.fechaCompromiso) && igual(n.notas, x.notas)));
    const mismoResto =
      mismaDeuda &&
      igual(meses, plan?.meses) &&
      mismoReparto(comoPropio(reparto), fila.ambito === "Compartido" ? await repartoDe(db, perfilId, id) : null) &&
      (["tipo", "productoOrigenId", "productoDestinoId", "fechaReal", "ambito", "responsableMiembroId", "tarjetaId", "contraparteId"] as const).every((c) => igual(nueva[c], fila[c])) &&
      mismoMonto(nueva.montoDestino, o.quedaDestino);
    const mismoContexto = CONTEXTO.every((c) => igual(nueva[c], fila[c]));
    if (mismoResto && mismoMonto(nueva.montoReal, o.queda)) {
      if (mismoContexto) throw new ErrorSif("No cambiaste nada. Corrige lo que esté mal y guarda.");
      await clasificarMovimiento(db, perfilId, id, datos);
      return { id, como: "datos" };
    }
    // CP-26: si solo se capturó de más, basta devolver la diferencia. Un ajuste siempre se reemplaza (CP-87), y una compra
    // a meses también, para que sus mensualidades salgan del monto correcto (T-1).
    if (mismoResto && !plan && mismoContexto && deuda.length === 0 && !o.quedaDestino && fila.tipo !== "Ajuste" && aEntero(nueva.montoReal!) < aEntero(o.queda)) {
      await revertir(db, perfilId, o, { caso: "error", fecha: hoy, monto: restarMontos(o.queda, [nueva.montoReal!]), notas: notaDe(fila) });
      return { id, como: "monto" };
    }
  }

  // Lo que ya pagaron sigue siendo de la misma persona: cada cobro se revierte y se registra otra vez en el gasto correcto.
  const destinoDe = (porCobrarId: string) => porCobrar.find((n) => n.de === porCobrarId);
  for (const xid of new Set(cobros.map((c) => c.porCobrarId))) {
    const suyos = cobros.filter((c) => c.porCobrarId === xid);
    const pagado = suyos.reduce((s, c) => s + aEntero(c.monto), 0n);
    const nuevaDeuda = destinoDe(xid);
    if (!nuevaDeuda || aEntero(nuevaDeuda.monto) < pagado || suyos.some((c) => c.moneda !== nueva.moneda))
      throw new ErrorSif(
        `Ya te pagaron ${suyos.map((c) => `${formatearMonto(c.monto, c.moneda)} el ${fechaCorta(c.fecha)}`).join(" y ")} de este gasto. Deja a esa persona en la lista con al menos lo que ya pagó y la misma moneda, o primero deshaz el cobro.`,
      );
  }
  for (const c of cobros) await revertirLoQueQueda(db, perfilId, await original(db, perfilId, c.id), hoy);
  await revertirLoQueQueda(db, perfilId, o, hoy);

  const heredado = nueva.tipo === fila.tipo ? tomar(fila, [...VINCULOS, "origenOcurrencia", "fechaOcurrencia"]) : {};
  if (nueva.tipo === fila.tipo) Object.assign(heredado, await conservarMeta(db, perfilId, fila, nueva));
  const correcto = await registrarTransaccion(
    db,
    { ...nueva, ...heredado, soloReferencia: fila.soloReferencia, transaccionCorregidaId: id },
    { reparto, meses, cuentasPorCobrar: porCobrar.map(({ de: _, ...x }) => x) },
  );
  for (const c of cobros)
    await registrarCobro(db, perfilId, destinoDe(c.porCobrarId)!.id, { monto: c.monto, productoId: c.productoId, fecha: c.fecha, notas: c.notas ?? undefined }, hoy, c.id);
  await pasarAnexos(db, perfilId, id, correcto);
  return { id: correcto, como: "nuevo" };
}

/** HU-13: el movimiento correcto lleva las etiquetas del original y se queda con sus archivos. */
async function pasarAnexos(db: Db, perfilId: string, de: string, a: string): Promise<void> {
  await guardarEtiquetas(db, perfilId, a, await etiquetasDe(db, perfilId, de));
  await db.update(adjunto).set({ transaccionId: a }).where(and(eq(adjunto.perfilId, perfilId), eq(adjunto.transaccionId, de)));
}

/** Un cobro cambia de cuenta, monto, fecha o notas; de quién y de qué es sale de lo que se cobra (EP-12 HU-04). */
async function corregirCobro(db: Db, perfilId: string, o: PorRevertir, datos: NuevoMovimiento, hoy: string): Promise<Corregido> {
  const { fila } = o;
  const producto = await leerProducto(db, perfilId, datos.productoId, "Elige a qué cuenta entró el dinero.");
  const monto = leerMontoPositivo(datos.monto, "lo que te pagó");
  const fecha = exigirFechaPasada(datos.fecha, hoy);
  if (!esCero(o.queda) && producto.id === fila.productoDestinoId && fecha === fila.fechaReal) {
    const mismasNotas = igual(opcional(datos.notas, "las notas", 1000), fila.notas);
    if (mismoMonto(monto, o.queda)) {
      if (mismasNotas) throw new ErrorSif("No cambiaste nada. Corrige lo que esté mal y guarda.");
      await clasificarMovimiento(db, perfilId, fila.id, { ...contextoDe(fila), notas: datos.notas });
      return { id: fila.id, como: "datos" };
    }
    if (mismasNotas && aEntero(monto) < aEntero(o.queda)) {
      await revertir(db, perfilId, o, { caso: "error", fecha: hoy, monto: restarMontos(o.queda, [monto]), notas: notaDe(fila) });
      return { id: fila.id, como: "monto" };
    }
  }
  await revertirLoQueQueda(db, perfilId, o, hoy);
  const { id } = await registrarCobro(db, perfilId, fila.cuentaPorCobrarId!, { monto, productoId: producto.id, fecha, notas: datos.notas }, hoy, fila.id);
  await pasarAnexos(db, perfilId, fila.id, id);
  return { id, como: "nuevo" };
}
