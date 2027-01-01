/** Tipo de cambio capturado a mano (P-01, EP-11 HU-08): aquí, lo necesario para los totales en MXN de EP-3 HU-11. */
import { and, desc, eq, lte, sql } from "drizzle-orm";
import { tipoCambio } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { esCero, leerMonto } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { exigirFechaPasada } from "@/lib/fechas";

/** El de esa fecha o el último anterior. */
export async function tipoCambioEn(db: Db, perfilId: string, fecha: string): Promise<{ fecha: string; mxnPorUsd: string } | null> {
  const [fila] = await db
    .select({ fecha: tipoCambio.fecha, mxnPorUsd: tipoCambio.mxnPorUsd })
    .from(tipoCambio)
    .where(and(eq(tipoCambio.perfilId, perfilId), lte(tipoCambio.fecha, fecha)))
    .orderBy(desc(tipoCambio.fecha))
    .limit(1);
  return fila ?? null;
}

/** Uno por fecha: capturarlo otra vez lo corrige. */
export async function guardarTipoCambio(db: Db, perfilId: string, fecha: string, valor: string, hoy: string): Promise<void> {
  const mxnPorUsd = leerMonto(valor, "el tipo de cambio", { decimales: 6 });
  if (esCero(mxnPorUsd)) throw new ErrorSif("El tipo de cambio debe ser mayor que 0.");
  await db
    .insert(tipoCambio)
    .values({ perfilId, fecha: exigirFechaPasada(fecha, hoy), mxnPorUsd })
    .onConflictDoUpdate({ target: [tipoCambio.perfilId, tipoCambio.fecha], set: { mxnPorUsd: sql`excluded.mxn_por_usd` } });
}
