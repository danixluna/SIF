import type { Db } from "@/db/tipos";
import { opcionesContraparte, TIPOS_CONTRAPARTE } from "@/modules/contrapartes/contrapartes";
import { datosParaCuenta } from "../cuentas/datos";

/** Opciones que comparten el alta y la edición de una deuda. */
export async function datosParaDeuda(db: Db, perfilId: string) {
  const { miembros, propuesta } = await datosParaCuenta(db, perfilId);
  return { miembros, propuesta, contrapartes: await opcionesContraparte(db, perfilId), tiposContraparte: Object.entries(TIPOS_CONTRAPARTE) };
}
