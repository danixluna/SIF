"use server";

import { revalidatePath } from "next/cache";
import { intentar, leerPorcentajes, type EstadoFormulario } from "@/lib/formularios";
import { conPerfil } from "@/lib/sesion";
import { guardarReparto } from "@/modules/reparto/reglas";

export async function guardar(_: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil((db, p) => guardarReparto(db, p.id, leerPorcentajes(datos))), "Reparto guardado.");
  revalidatePath("/", "layout");
  return resultado;
}
