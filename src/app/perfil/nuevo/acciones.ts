"use server";

import { redirect } from "next/navigation";
import { hoy } from "@/lib/fechas";
import { intentar, texto, type EstadoFormulario } from "@/lib/formularios";
import { conUsuario } from "@/lib/sesion";
import { crearPerfil } from "@/modules/perfil-miembros/perfil";

export async function guardarPerfil(_: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const nombres = datos.getAll("otro_nombre").map(String);
  const roles = datos.getAll("otro_rol").map(String);
  const resultado = await intentar(async () => {
    await conUsuario((db, usuarioId) =>
      crearPerfil(
        db,
        usuarioId,
        {
          nombreUsuario: texto(datos, "nombre_usuario"),
          nombrePropio: texto(datos, "nombre_propio"),
          nombrePerfil: texto(datos, "nombre_perfil"),
          otros: nombres.map((nombre, i) => ({ nombre, rol: roles[i] === "Pareja" ? "Pareja" : "Otro" })),
        },
        hoy(),
      ),
    );
  });
  if (resultado.error) return resultado;
  redirect("/perfil");
}
