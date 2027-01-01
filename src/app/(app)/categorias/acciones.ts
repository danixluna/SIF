"use server";

import { revalidatePath } from "next/cache";
import { intentar, texto, type EstadoFormulario } from "@/lib/formularios";
import { conPerfil, type Perfil } from "@/lib/sesion";
import type { Db } from "@/db/tipos";
import { crearCategoria, desactivarCategoria, reactivarCategoria, renombrarCategoria } from "@/modules/perfil-miembros/categorias";

async function guardar(fn: (db: Db, perfil: Perfil) => Promise<void>, listo?: string): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil(fn), listo);
  revalidatePath("/categorias");
  return resultado;
}

export async function crear(_: EstadoFormulario, datos: FormData) {
  const nombre = texto(datos, "nombre");
  return guardar(
    (db, p) =>
      crearCategoria(db, p.id, {
        nombre,
        padreId: texto(datos, "padre") || undefined,
        ingreso: datos.has("ingreso"),
        gasto: datos.has("gasto"),
        transferencia: datos.has("transferencia"),
      }),
    `Se creó ${nombre.trim()}.`,
  );
}

export async function renombrar(id: string, _: EstadoFormulario, datos: FormData) {
  return guardar((db, p) => renombrarCategoria(db, p.id, id, texto(datos, "nombre")), "Guardado.");
}

export async function desactivar(id: string) {
  return guardar((db, p) => desactivarCategoria(db, p.id, id));
}

export async function reactivar(id: string) {
  return guardar((db, p) => reactivarCategoria(db, p.id, id));
}
