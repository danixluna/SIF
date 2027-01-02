/**
 * Movimientos confirmados (EP-10 HU-01, HU-05, HU-07 y HU-11; EP-12 HU-02 y HU-03). Aquí se leen y validan los datos de la
 * persona; los saldos los mueve la base al registrar (D2) y ahí se vuelven a validar las reglas de RT-02.
 */
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { categoria, deuda, miembro, transaccion } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { aEntero, esCero, formatearMonto, leerMonto, restarMontos, type Moneda } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { esFecha, exigirFechaFutura, exigirFechaPasada } from "@/lib/fechas";
import { esUuid, leerEntero, obligatorio, opcional } from "@/lib/texto";
import { resolverContraparte, type ContraparteElegida } from "@/modules/contrapartes/contrapartes";
import { leerReparto, type FilaReparto, type RepartoPropio } from "@/modules/reparto/reglas";
import { leerVinculo, type VinculoServicio } from "@/modules/servicios/vinculo";
import { leerMeta, SIN_META, type VinculoMeta } from "@/modules/metas/vinculo";
import { leerConcepto, SIN_CONCEPTO, type VinculoConcepto } from "@/modules/presupuesto/vinculo";
import { guardarEtiquetas } from "@/modules/etiquetas/etiquetas";
import { COMPARTIDO, DECISIONES, MOTIVOS, NECESIDADES, RESULTADOS, TIPOS, type Tipo } from "./catalogos";
import { registrarTransaccion, type Hijas, type NuevaTransaccion } from "./confirmarTransaccion";

/** HU-05 y HU-13: todo es opcional. */
export interface Contexto {
  motivo?: string;
  motivoLibre?: string;
  decision?: string;
  necesidad?: string;
  resultado?: string;
  notas?: string;
  /** Sus nombres (HU-13). Sin ellas, no cambian. */
  etiquetas?: string[];
}

export interface NuevoMovimiento extends Contexto {
  tipo: string;
  /** Aún no pasa: se anota con lo que se espera y no mueve saldos (HU-02). */
  planeado?: boolean;
  /** Gasto: el servicio que se paga (HU-06). */
  servicio?: VinculoServicio;
  /** Ingreso y transferencia: la meta a la que suma o de la que resta (EP-8 HU-09). */
  meta?: VinculoMeta;
  /** El concepto del presupuesto en el que cuenta. Sin él, lo decide su categoría (W-6). */
  concepto?: VinculoConcepto;
  /** El de un ingreso, gasto o ajuste; en una transferencia, de dónde sale. */
  productoId: string;
  /** Transferencia: a dónde llega. */
  destinoId?: string;
  /** Ajuste: si el saldo sube o baja. */
  sentido?: string;
  monto: string;
  /** Transferencia entre monedas: lo que llegó. */
  montoDestino?: string;
  fecha: string;
  categoriaId?: string;
  tarjetaId?: string;
  contraparte?: ContraparteElegida;
  /** Ingreso y gasto: el Id de un miembro, o COMPARTIDO (HU-11). */
  deQuien?: string;
  /** Compartido: cómo se reparte solo este (EP-12 HU-02). Sin él, el reparto predeterminado. */
  reparto?: RepartoPropio;
  /** Gasto con una tarjeta de crédito: a cuántos meses sin intereses (T-1). Vacío, en un solo pago. */
  meses?: string;
  /** Pago a una deuda: se paga más de lo que se debe a propósito, y queda saldo a favor (P-04). */
  sobrepago?: boolean;
  /** Cargo de una deuda que ya estaba en su saldo inicial: no mueve saldos (P-03). Solo lo usa EP-4 HU-08. */
  soloReferencia?: boolean;
  /** Gasto: lo que deben terceros (EP-12 HU-03). */
  porCobrar?: { /** Al corregir, la cuenta por cobrar de donde viene el renglón. */ de?: string; contraparte: ContraparteElegida; monto: string; fechaCompromiso?: string; notas?: string }[];
}

function deCatalogo<T extends object>(valor: string | undefined, catalogo: T): keyof T | null {
  if (!valor) return null;
  if (!Object.hasOwn(catalogo, valor)) throw new ErrorSif("Elige una opción de la lista.");
  return valor as keyof T;
}

const leerContexto = (c: Contexto) => ({
  motivo: deCatalogo(c.motivo, MOTIVOS),
  motivoLibre: opcional(c.motivoLibre, "el detalle del motivo", 500),
  tipoDecision: deCatalogo(c.decision, DECISIONES),
  necesidadPercibida: deCatalogo(c.necesidad, NECESIDADES),
  resultadoEsperado: deCatalogo(c.resultado, RESULTADOS),
  notas: opcional(c.notas, "las notas", 1000),
});

export function leerMontoPositivo(valor: string, campo: string): string {
  const monto = leerMonto(valor, campo);
  if (esCero(monto)) throw new ErrorSif(`Revisa ${campo}: debe ser mayor que 0.`);
  return monto;
}

/** El producto con su moneda. Que esté activo lo cuida la base (SIFT6). */
export async function leerProducto(db: Db, perfilId: string, id: string | undefined, falta: string): Promise<{ id: string; moneda: Moneda }> {
  const [p] = id && esUuid(id)
    ? ((await db.execute(sql`SELECT id::text, moneda FROM producto WHERE perfil_id = ${perfilId} AND id = ${id}::uuid`)) as unknown as { id: string; moneda: Moneda }[])
    : [];
  if (!p) throw new ErrorSif(falta);
  return p;
}

/** Activa y del perfil. Que aplique al tipo de movimiento lo cuida la base (SIFT3, SIFT4). */
export async function leerCategoria(db: Db, perfilId: string, id: string | undefined): Promise<string> {
  const [c] = id && esUuid(id)
    ? await db.select({ estado: categoria.estado }).from(categoria).where(and(eq(categoria.perfilId, perfilId), eq(categoria.id, id)))
    : [];
  if (!c) throw new ErrorSif("Elige la categoría.");
  if (c.estado !== "Activo") throw new ErrorSif("Esa categoría está inactiva. Elige otra o reactívala.");
  return id!;
}

/** HU-11: de una persona, o compartido. */
export async function leerPertenencia(db: Db, perfilId: string, deQuien: string | undefined): Promise<Pick<NuevaTransaccion, "ambito" | "responsableMiembroId">> {
  if (deQuien === COMPARTIDO) return { ambito: "Compartido" };
  const [m] = deQuien && esUuid(deQuien)
    ? await db.select({ nombre: miembro.nombre, estado: miembro.estado }).from(miembro).where(and(eq(miembro.perfilId, perfilId), eq(miembro.id, deQuien))).for("share")
    : [];
  if (!m) throw new ErrorSif("Elige de quién es.");
  if (m.estado !== "Activo") throw new ErrorSif(`${m.nombre} está inactivo como miembro. Elige a otra persona.`);
  return { ambito: "Individual", responsableMiembroId: deQuien };
}

/** Con `de`, los Ids nuevos permiten pasar los cobros de una cuenta por cobrar a la que la reemplaza (HU-12). */
async function leerPorCobrar(db: Db, perfilId: string, lineas: NonNullable<NuevoMovimiento["porCobrar"]>, monto: string, moneda: Moneda) {
  const filas: (NonNullable<Hijas["cuentasPorCobrar"]>[number] & { id: string; de?: string })[] = [];
  for (const l of lineas) {
    const contraparteId = await resolverContraparte(db, perfilId, l.contraparte);
    if (!contraparteId) throw new ErrorSif("Escribe quién te debe, o quita ese renglón.");
    if (l.fechaCompromiso && !esFecha(l.fechaCompromiso)) throw new ErrorSif("La fecha en que te van a pagar no es válida.");
    filas.push({ id: randomUUID(), de: l.de || undefined, contraparteId, monto: leerMontoPositivo(l.monto, "lo que te deben"), fechaCompromiso: l.fechaCompromiso || null, notas: opcional(l.notas, "las notas de lo que te deben", 500) });
  }
  if (filas.length > 0) {
    // CP-16. La base también lo rechaza (SIFX8); aquí el mensaje dice cuánto.
    const [s] = (await db.execute(sql`
      SELECT x.suma::text, x.suma > ${monto}::numeric AS excede
        FROM (SELECT ${sql.join(filas.map((f) => sql`${f.monto}::numeric`), sql` + `)} AS suma) x`)) as unknown as { suma: string; excede: boolean }[];
    if (s!.excede) throw new ErrorSif(`Lo que te deben suma ${formatearMonto(s!.suma, moneda)}, más que el gasto de ${formatearMonto(monto, moneda)}.`);
  }
  return filas;
}

/** De 2 a 60, y al menos 1 peso o dólar cada uno. */
export function leerMeses(valor: string, total: string): number {
  const meses = leerEntero(valor, "a cuántos meses", 60, 2);
  if (aEntero(total) < aEntero(String(meses))) throw new ErrorSif("Ese monto es muy pequeño para tantos meses. Revisa los dos.");
  return meses;
}

/** P-10: gastar más de lo disponible se permite, con aviso. */
export async function avisoDisponible(db: Db, perfilId: string, productoId: string): Promise<string | undefined> {
  const [d] = (await db.execute(sql`
    SELECT c.nombre, p.moneda, v.saldo_disponible::text AS disponible
      FROM vw_cuenta_saldo_disponible v
      JOIN cuenta c   ON c.perfil_id = v.perfil_id AND c.id = v.cuenta_id
      JOIN producto p ON p.perfil_id = v.perfil_id AND p.id = v.cuenta_id
     WHERE v.perfil_id = ${perfilId} AND v.saldo_disponible < 0
       AND v.cuenta_id = COALESCE((SELECT a.cuenta_padre_id FROM apartado a WHERE a.perfil_id = ${perfilId} AND a.id = ${productoId}::uuid), ${productoId}::uuid)`)) as unknown as {
    nombre: string; moneda: Moneda; disponible: string;
  }[];
  return d && `Ojo: el disponible de ${d.nombre} quedó en ${formatearMonto(d.disponible, d.moneda)}.`;
}

/** Valida lo capturado y arma la fila con lo que deben terceros y su reparto. No registra el movimiento. */
export async function prepararMovimiento(db: Db, perfilId: string, datos: NuevoMovimiento, hoy: string) {
  if (!Object.hasOwn(TIPOS, datos.tipo)) throw new ErrorSif("Elige el tipo de movimiento.");
  const tipo = datos.tipo as Tipo;
  const producto = await leerProducto(db, perfilId, datos.productoId, tipo === "Transferencia" ? "Elige de dónde sale el dinero." : "Elige la cuenta.");
  const planeado = datos.planeado ?? false;
  if (planeado && tipo === "Ajuste") throw new ErrorSif("Un ajuste corrige el saldo de hoy: no se puede planear.");
  const monto = leerMontoPositivo(datos.monto, "el monto");
  const fila: NuevaTransaccion = {
    ...leerContexto(datos), perfilId, tipo, moneda: producto.moneda, soloReferencia: datos.soloReferencia ?? false,
    ...(planeado
      ? { estadoTransaccion: "Planeada", montoEsperado: monto, fechaEsperada: exigirFechaFutura(datos.fecha, hoy) }
      : { estadoTransaccion: "Confirmada", montoReal: monto, fechaReal: exigirFechaPasada(datos.fecha, hoy) }),
  };
  let porCobrar: Awaited<ReturnType<typeof leerPorCobrar>> = [];
  let reparto: FilaReparto[] | undefined;
  let meses: number | null = null;

  if (tipo === "Ajuste") {
    if (datos.sentido !== "sube" && datos.sentido !== "baja") throw new ErrorSif("Elige si el saldo sube o baja.");
    fila[datos.sentido === "sube" ? "productoDestinoId" : "productoOrigenId"] = producto.id;
    fila.notas = obligatorio(datos.notas, "la nota que explica el ajuste", 1000);
  } else {
    fila.categoriaId = await leerCategoria(db, perfilId, datos.categoriaId);
    fila[tipo === "Ingreso" ? "productoDestinoId" : "productoOrigenId"] = producto.id;
  }
  if (tipo === "Transferencia") {
    const destino = await leerProducto(db, perfilId, datos.destinoId, "Elige a dónde llega el dinero.");
    if (destino.id === producto.id) throw new ErrorSif("Elige dos cuentas distintas.");
    fila.productoDestinoId = destino.id;
    // De un planeado, lo que llega se sabe hasta que pasa.
    if (destino.moneda !== producto.moneda && !planeado) {
      fila.montoDestino = leerMontoPositivo(datos.montoDestino ?? "", "el monto que llegó");
      // P-01: el tipo de cambio sale de los dos montos.
      const [c] = (await db.execute(sql`SELECT sif.tipo_cambio_resultante(${producto.moneda}::moneda, ${monto}::numeric, ${fila.montoDestino}::numeric)::text AS tc`)) as unknown as { tc: string }[];
      if (esCero(c!.tc) || c!.tc.split(".")[0]!.length > 12) throw new ErrorSif("Revisa los dos montos: el tipo de cambio que resulta no es posible.");
      fila.tipoCambioAplicado = c!.tc;
    }
  }
  if (tipo === "Ingreso" || tipo === "Gasto") {
    Object.assign(fila, await leerPertenencia(db, perfilId, datos.deQuien));
    if (datos.tarjetaId) {
      if (!esUuid(datos.tarjetaId)) throw new ErrorSif("Esa tarjeta no existe en tu perfil.");
      fila.tarjetaId = datos.tarjetaId;
    }
    if (tipo === "Gasto" && !planeado && datos.meses?.trim()) {
      const [d] = await db.select({ tipo: deuda.tipo }).from(deuda).where(and(eq(deuda.perfilId, perfilId), eq(deuda.id, producto.id)));
      if (d?.tipo !== "TarjetaCredito" || datos.soloReferencia) throw new ErrorSif("Solo una compra con tarjeta de crédito puede ir a meses.");
      meses = leerMeses(datos.meses, monto);
    }
    if (tipo === "Gasto" && !planeado && datos.porCobrar?.length) porCobrar = await leerPorCobrar(db, perfilId, datos.porCobrar, monto, producto.moneda);
    // Primero terceros, luego hogar (EP-12 HU-03).
    // Un planeado solo guarda el reparto propio; el predeterminado se toma al confirmarlo.
    if (fila.ambito === "Compartido" && (!planeado || datos.reparto)) reparto = await leerReparto(db, perfilId, datos.reparto, restarMontos(monto, porCobrar.map((c) => c.monto)), producto.moneda);
  }
  if (tipo !== "Ajuste" && datos.contraparte) fila.contraparteId = await resolverContraparte(db, perfilId, datos.contraparte);
  if (tipo === "Gasto" && datos.servicio?.servicioId) {
    const vinculo = (await leerVinculo(db, perfilId, datos.servicio))!;
    Object.assign(fila, vinculo.fila, { contraparteId: fila.contraparteId ?? vinculo.proveedorId });
  }

  const meta = await leerMeta(db, perfilId, datos.meta, fila);
  if (meta) Object.assign(fila, meta);
  const concepto = await leerConcepto(db, perfilId, datos.concepto);
  if (concepto && fila.servicioId) throw new ErrorSif("El pago de un servicio ya cuenta en el presupuesto del servicio. Elige uno de los dos.");
  if (concepto) Object.assign(fila, concepto);

  return { fila, porCobrar, reparto, meses };
}

/** P-04: pagar más de lo que se debe se acepta solo si la persona lo confirma. */
export async function exigirSinSobrepago(db: Db, perfilId: string, fila: NuevaTransaccion): Promise<void> {
  const [d] = (await db.execute(sql`
    SELECT d.nombre, d.saldo_pendiente::text AS saldo, p.moneda FROM deuda d JOIN producto p ON p.perfil_id = d.perfil_id AND p.id = d.id
     WHERE d.perfil_id = ${perfilId} AND d.id = ${fila.productoDestinoId}::uuid AND d.saldo_pendiente < ${fila.montoDestino ?? fila.montoReal}::numeric`)) as unknown as { nombre: string; saldo: string; moneda: Moneda }[];
  if (d) throw new ErrorSif(`Ese pago es más de lo que se debe en ${d.nombre}: ${formatearMonto(d.saldo, d.moneda)}. Si es correcto, marca que quieres dejar saldo a favor.`);
}

/** HU-01, HU-07 y HU-11. Devuelve el Id y, si hace falta, un aviso. */
export async function registrarMovimiento(db: Db, perfilId: string, datos: NuevoMovimiento, hoy: string): Promise<{ id: string; monto: string; moneda: Moneda; aviso?: string }> {
  const { fila, porCobrar, reparto, meses } = await prepararMovimiento(db, perfilId, datos, hoy);
  const planeado = fila.estadoTransaccion === "Planeada";
  if (fila.tipo === "Transferencia" && !planeado && !datos.sobrepago) await exigirSinSobrepago(db, perfilId, fila);
  const id = await registrarTransaccion(db, fila, { reparto, meses, cuentasPorCobrar: porCobrar.map(({ de: _, ...c }) => c) });
  if (datos.etiquetas?.length) await guardarEtiquetas(db, perfilId, id, datos.etiquetas);
  return { id, monto: (fila.montoReal ?? fila.montoEsperado)!, moneda: fila.moneda!, aviso: fila.productoOrigenId && !planeado ? await avisoDisponible(db, perfilId, fila.productoOrigenId) : undefined };
}

/** Si se puede cambiar a qué está ligado: no corrige a otro, ni se ha corregido o deshecho (RT-05, R-1). */
export const PUEDE_CAMBIAR_VINCULO = sql`(transaccion.estado_transaccion <> 'Anulada' AND transaccion.transaccion_corregida_id IS NULL AND transaccion.transaccion_revertida_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM transaccion r WHERE r.perfil_id = transaccion.perfil_id AND transaccion.id IN (r.transaccion_revertida_id, r.transaccion_corregida_id)))`;
export const PUEDE_CAMBIAR_SERVICIO = sql`(transaccion.tipo = 'Gasto' AND ${PUEDE_CAMBIAR_VINCULO})`;

/**
 * HU-05, HU-06 y HU-13: lo que no mueve saldos se puede cambiar después y queda en la bitácora.
 * Un ajuste no lleva categoría, y un cobro conserva la suya (EP-12 HU-04). Con un servicio, la necesidad es la del servicio.
 */
export async function clasificarMovimiento(db: Db, perfilId: string, id: string, datos: Contexto & { categoriaId?: string; servicio?: VinculoServicio; meta?: VinculoMeta; concepto?: VinculoConcepto }): Promise<void> {
  const delPerfil = and(eq(transaccion.perfilId, perfilId), eq(transaccion.id, id));
  const [t] = esUuid(id)
    ? await db
        .select({
          tipo: transaccion.tipo, estado: transaccion.estadoTransaccion, categoriaId: transaccion.categoriaId, cobro: transaccion.cuentaPorCobrarId, servicioId: transaccion.servicioId,
          ocurrencia: transaccion.fechaOcurrencia, necesidad: transaccion.necesidadPercibida, cambiaServicio: sql<boolean>`${PUEDE_CAMBIAR_SERVICIO}`,
          cambiaVinculo: sql<boolean>`${PUEDE_CAMBIAR_VINCULO}`, metaId: transaccion.metaFinancieraId, sentido: transaccion.sentidoMeta, conceptoId: transaccion.conceptoPresupuestalId,
          productoOrigenId: transaccion.productoOrigenId, productoDestinoId: transaccion.productoDestinoId,
        })
        .from(transaccion).where(delPerfil).for("update")
    : [];
  if (!t) throw new ErrorSif("Ese movimiento no existe en tu perfil.");
  if (t.estado === "Anulada") throw new ErrorSif("Un movimiento anulado ya no cambia.");
  const contexto: Partial<NuevaTransaccion> = leerContexto(datos);
  if (t.tipo === "Ajuste") obligatorio(datos.notas, "la nota que explica el ajuste", 1000);
  if (datos.servicio && ((datos.servicio.servicioId || null) !== t.servicioId || (datos.servicio.ocurrencia || null) !== t.ocurrencia)) {
    if (!t.cambiaServicio) throw new ErrorSif(t.tipo === "Gasto" ? "Este gasto ya se corrigió o se deshizo: su servicio no cambia." : "Solo un gasto se liga a un servicio.");
    Object.assign(contexto, (await leerVinculo(db, perfilId, datos.servicio))?.fila ?? { servicioId: null, origenOcurrencia: null, fechaOcurrencia: null });
  } else if (t.servicioId) contexto.necesidadPercibida = t.necesidad;
  if (datos.meta && ((datos.meta.metaId || null) !== t.metaId || (datos.meta.metaId && datos.meta.sentido && datos.meta.sentido !== t.sentido))) {
    if (!t.cambiaVinculo) throw new ErrorSif("Este movimiento ya se corrigió o se deshizo: su meta no cambia.");
    Object.assign(contexto, (await leerMeta(db, perfilId, datos.meta, t)) ?? SIN_META);
  }
  if (datos.concepto && (datos.concepto.conceptoId || null) !== t.conceptoId) {
    if (!t.cambiaVinculo) throw new ErrorSif("Este movimiento ya se corrigió o se deshizo: su lugar en el presupuesto no cambia.");
    const concepto = await leerConcepto(db, perfilId, datos.concepto);
    if (concepto && (contexto.servicioId === undefined ? t.servicioId : contexto.servicioId)) throw new ErrorSif("El pago de un servicio ya cuenta en el presupuesto del servicio. Elige uno de los dos.");
    // Lo generado desde su concepto deja de ser una de sus fechas; si es de un servicio, sigue siendo uno de sus pagos.
    Object.assign(contexto, concepto ?? { ...SIN_CONCEPTO, ...(t.conceptoId && !contexto.servicioId && { origenOcurrencia: null, fechaOcurrencia: null }) });
  } else if (contexto.servicioId && t.conceptoId) Object.assign(contexto, SIN_CONCEPTO);
  const cambia = t.tipo !== "Ajuste" && !t.cobro && datos.categoriaId !== t.categoriaId;
  await db.update(transaccion).set({ ...contexto, ...(cambia && { categoriaId: await leerCategoria(db, perfilId, datos.categoriaId) }) }).where(delPerfil);
  if (datos.etiquetas) await guardarEtiquetas(db, perfilId, id, datos.etiquetas);
}
