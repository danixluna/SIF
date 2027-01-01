"use server";

import { revalidatePath } from "next/cache";
import { intentar, leerPorcentajes, texto, type EstadoFormulario } from "@/lib/formularios";
import { conPerfil } from "@/lib/sesion";
import { guardarRegla } from "@/modules/reparto/reglas";

export async function guardar(_: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil((db, p) => guardarRegla(db, p.id, texto(datos, "vigente_desde"), leerPorcentajes(datos))), "Regla guardada.");
  revalidatePath("/reparto");
  return resultado;
}
