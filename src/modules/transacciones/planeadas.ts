/**
 * Movimientos planeados (EP-10 HU-02, HU-03, HU-04 y HU-10): cambiar lo que se espera, confirmar cuando pasa, anular y borrar.
 * Anotarlos es registrarMovimiento con `planeado`. No mueven saldos hasta confirmarse (P-02).
 */
import { and, eq } from "drizzle-orm";
import { adjunto, transaccion, transaccionReparto } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import type { Moneda } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { esUuid } from "@/lib/texto";
import { conservarMeta } from "@/modules/metas/vinculo";
import { guardarEtiquetas } from "@/modules/etiquetas/etiquetas";
import { guardarPlaneada } from "./confirmarTransaccion";
import { avisoDisponible, exigirSinSobrepago, prepararMovimiento, type NuevoMovimiento } from "./movimientos";

const suya = (perfilId: string, id: string) => and(eq(transaccion.perfilId, perfilId), eq(transaccion.id, id));

async function obtenerPlaneada(db: Db, perfilId: string, id: string) {
  const [fila] = esUuid(id) ? await db.select().from(transaccion).where(suya(perfilId, id)).for("update") : [];
  if (!fila) throw new ErrorSif("Ese movimiento no existe en tu perfil.");
  if (fila.estadoTransaccion !== "Planeada") throw new ErrorSif(fila.estadoTransaccion === "Confirmada" ? "Ese movimiento ya se confirmó." : "Ese movimiento ya se anuló.");
  return fila;
}

/** El tipo, el servicio, la meta y el concepto son los que ya tenía; con un servicio, también su necesidad. */
async function preparar(db: Db, perfilId: string, id: string, datos: NuevoMovimiento, hoy: string) {
  const antes = await obtenerPlaneada(db, perfilId, id);
  // Una fecha que ya pasó se puede dejar como estaba mientras se cambia lo demás.
  const conFecha = datos.planeado && datos.fecha === antes.fechaEsperada ? datos.fecha : hoy;
  const listo = await prepararMovimiento(db, perfilId, { ...datos, tipo: antes.tipo, servicio: undefined, meta: undefined, concepto: undefined }, conFecha);
  Object.assign(listo.fila, await conservarMeta(db, perfilId, antes, listo.fila));
  if (antes.servicioId) listo.fila.necesidadPercibida = antes.necesidadPercibida;
  return listo;
}

/** HU-02: cambiar lo que se espera. */
export async function cambiarPlaneado(db: Db, perfilId: string, id: string, datos: NuevoMovimiento, hoy: string): Promise<void> {
  const { fila, reparto } = await preparar(db, perfilId, id, { ...datos, planeado: true }, hoy);
  await guardarPlaneada(db, id, fila, { reparto });
  if (datos.etiquetas) await guardarEtiquetas(db, perfilId, id, datos.etiquetas);
}

/** HU-03: con lo que de verdad pasó, que puede no ser lo esperado. Lo esperado se conserva. */
export async function confirmarPlaneado(db: Db, perfilId: string, id: string, datos: NuevoMovimiento, hoy: string): Promise<{ monto: string; moneda: Moneda; aviso?: string }> {
  const { fila, porCobrar, reparto, meses } = await preparar(db, perfilId, id, { ...datos, planeado: false }, hoy);
  if (fila.tipo === "Transferencia" && !datos.sobrepago) await exigirSinSobrepago(db, perfilId, fila);
  await guardarPlaneada(db, id, fila, { reparto, meses, cuentasPorCobrar: porCobrar.map(({ de: _, ...c }) => c) });
  if (datos.etiquetas) await guardarEtiquetas(db, perfilId, id, datos.etiquetas);
  return { monto: fila.montoReal!, moneda: fila.moneda!, aviso: fila.productoOrigenId ? await avisoDisponible(db, perfilId, fila.productoOrigenId) : undefined };
}

/** HU-04: ya no va a pasar. Queda a la vista como Anulada. */
export async function anularPlaneado(db: Db, perfilId: string, id: string): Promise<void> {
  await obtenerPlaneada(db, perfilId, id);
  await db.update(transaccion).set({ estadoTransaccion: "Anulada" }).where(suya(perfilId, id));
}

/** HU-10: se anotó por error. Devuelve las rutas de sus archivos, que se borran después del almacén. */
export async function borrarPlaneado(db: Db, perfilId: string, id: string): Promise<string[]> {
  const fila = await obtenerPlaneada(db, perfilId, id);
  if (fila.conceptoPresupuestalId) throw new ErrorSif("Este movimiento viene de tu presupuesto. Si ya no va a pasar, anúlalo.");
  const archivos = await db.delete(adjunto).where(and(eq(adjunto.perfilId, perfilId), eq(adjunto.transaccionId, id))).returning({ ruta: adjunto.rutaAlmacenamiento });
  await db.delete(transaccionReparto).where(and(eq(transaccionReparto.perfilId, perfilId), eq(transaccionReparto.transaccionId, id)));
  await db.delete(transaccion).where(suya(perfilId, id));
  return archivos.map((a) => a.ruta);
}
