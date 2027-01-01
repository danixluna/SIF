"use server";

import { revalidatePath } from "next/cache";
import type { Db } from "@/db/tipos";
import { formatearMonto } from "@/lib/dinero";
import { hoy } from "@/lib/fechas";
import { intentar, texto, type EstadoFormulario } from "@/lib/formularios";
import { conPerfil, type Perfil } from "@/lib/sesion";
import { condonar, registrarCobro } from "@/modules/reparto/porCobrar";

async function guardar(fn: (db: Db, perfil: Perfil) => Promise<string | void>, listo?: string): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil(fn), listo);
  revalidatePath("/", "layout");
  return resultado;
}

/** EP-12 HU-04. */
export async function cobrar(id: string, _: EstadoFormulario, datos: FormData) {
  return guardar(async (db, p) => {
    const cobro = await registrarCobro(db, p.id, id, { monto: texto(datos, "monto"), productoId: texto(datos, "cuenta"), fecha: texto(datos, "fecha"), notas: texto(datos, "notas") }, hoy());
    return `Se registró el cobro de ${formatearMonto(cobro.monto, cobro.moneda)}.`;
  });
}

/** EP-12 HU-06. */
export async function darPorPerdida(id: string, _: EstadoFormulario, datos: FormData) {
  return guardar((db, p) => condonar(db, p.id, id, texto(datos, "nota"), hoy()));
}
