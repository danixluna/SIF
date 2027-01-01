"use server";

import { revalidatePath } from "next/cache";
import type { Db } from "@/db/tipos";
import { intentar, texto, type EstadoFormulario } from "@/lib/formularios";
import { conPerfil, type Perfil } from "@/lib/sesion";
import { cambiarEstadoContraparte, crearContraparte, editarContraparte } from "@/modules/contrapartes/contrapartes";

async function guardar(fn: (db: Db, perfil: Perfil) => Promise<void>, listo?: string): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil(fn), listo);
  revalidatePath("/contrapartes");
  return resultado;
}

const leer = (datos: FormData) => ({ nombre: texto(datos, "nombre"), tipo: texto(datos, "tipo"), alias: texto(datos, "alias") });

export async function crear(_: EstadoFormulario, datos: FormData) {
  return guardar(async (db, p) => void (await crearContraparte(db, p.id, leer(datos))), `Se agregó ${texto(datos, "nombre").trim()}.`);
}

export async function editar(id: string, _: EstadoFormulario, datos: FormData) {
  return guardar((db, p) => editarContraparte(db, p.id, id, leer(datos)), "Guardado.");
}

export async function desactivar(id: string) {
  return guardar((db, p) => cambiarEstadoContraparte(db, p.id, id, "Inactivo"));
}

export async function reactivar(id: string) {
  return guardar((db, p) => cambiarEstadoContraparte(db, p.id, id, "Activo"));
}
