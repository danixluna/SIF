"use server";

import { revalidatePath } from "next/cache";
import { intentar, texto, type EstadoFormulario } from "@/lib/formularios";
import { conUsuario } from "@/lib/sesion";
import { editarNombreParaMostrar } from "@/modules/usuario/usuario";

export async function guardarNombre(_: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conUsuario((db, id) => editarNombreParaMostrar(db, id, texto(datos, "nombre_para_mostrar"))), "Guardado.");
  revalidatePath("/perfil");
  return resultado;
}
