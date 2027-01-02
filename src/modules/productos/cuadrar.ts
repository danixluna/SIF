/** Cuadrar el saldo con el banco (EP-3 HU-15, CP-64): un Ajuste por la diferencia, con nota obligatoria. */
import { sql } from "drizzle-orm";
import type { Db } from "@/db/tipos";
import { esCero, esNegativo, leerMonto, sinSigno, type Moneda } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { exigirFechaPasada, fechaLarga } from "@/lib/fechas";
import { obligatorio } from "@/lib/texto";
import { registrarTransaccion } from "@/modules/transacciones/confirmarTransaccion";
import { obtenerProducto } from "./cuentas";

export interface Cuadre {
  saldoReal: string;
  fecha: string;
  nota: string;
}

/**
 * Compara el saldo real con el que SIF tenía al final de esa fecha, ya sin los errores corregidos (T-5): lo registrado después no
 * cuenta como diferencia.
 * Devuelve la diferencia, o null si ya cuadraba (no se registra nada).
 * En una deuda, un saldo negativo es a favor. Una inversión se valúa igual (EP-3 HU-09, inversiones.ts).
 */
export async function cuadrarSaldo(db: Db, perfilId: string, productoId: string, datos: Cuadre, hoy: string): Promise<{ diferencia: string; moneda: Moneda } | null> {
  const p = await obtenerProducto(db, perfilId, productoId, ["Cuenta", "Apartado", "Inversion", "Deuda"]);
  const real = leerMonto(datos.saldoReal, p.tipoProducto === "Inversion" ? "el valor" : "el saldo real", { negativo: p.tipoProducto === "Cuenta" || p.tipoProducto === "Deuda" });
  const fechaReal = exigirFechaPasada(datos.fecha, hoy);
  const notas = obligatorio(datos.nota, "la nota que explica el ajuste", 500);

  const [r] = (await db.execute(sql`
    SELECT (${real}::numeric - sif.saldo_corregido_al(${perfilId}::uuid, ${productoId}::uuid, ${fechaReal}::date))::text AS diferencia,
           (SELECT min(t.fecha_real)::text FROM transaccion t
             WHERE t.perfil_id = ${perfilId} AND t.estado_transaccion = 'Confirmada'
               AND ${productoId}::uuid IN (t.producto_origen_id, t.producto_destino_id)) AS desde`)) as unknown as { diferencia: string; desde: string | null }[];
  // Antes de su primer movimiento SIF no conoce el saldo; un ajuste ahí se sumaría al saldo inicial.
  if (r!.desde && fechaReal < r!.desde) throw new ErrorSif(`Sus movimientos en SIF empiezan el ${fechaLarga(r!.desde)}. Usa un saldo de ese día o posterior.`);
  const { diferencia } = r!;
  if (esCero(diferencia)) return null;
  await registrarTransaccion(db, {
    perfilId,
    estadoTransaccion: "Confirmada",
    tipo: "Ajuste",
    moneda: p.moneda,
    [esNegativo(diferencia) ? "productoOrigenId" : "productoDestinoId"]: productoId,
    montoReal: sinSigno(diferencia),
    fechaReal,
    notas,
  });
  return { diferencia, moneda: p.moneda };
}
