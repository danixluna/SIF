"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Db } from "@/db/tipos";
import { hoy } from "@/lib/fechas";
import { intentar, texto, type EstadoFormulario } from "@/lib/formularios";
import { conPerfil, type Perfil } from "@/lib/sesion";
import type { EstadoMeta } from "@/modules/metas/catalogos";
import { cambiarEstadoMeta, crearMeta, editarMeta, type DatosMeta } from "@/modules/metas/metas";

async function guardar(fn: (db: Db, perfil: Perfil) => Promise<string | void>, listo?: string): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil(fn), listo);
  revalidatePath("/", "layout");
  return resultado;
}

const leerMeta = (datos: FormData): DatosMeta => ({
  nombre: texto(datos, "nombre"),
  descripcion: texto(datos, "descripcion"),
  deQuien: texto(datos, "de_quien"),
  objetivo: texto(datos, "objetivo"),
  fechaObjetivo: texto(datos, "fecha_objetivo"),
  prioridad: texto(datos, "prioridad"),
  fuente: texto(datos, "fuente"),
  destinoId: texto(datos, "destino"),
  estrategia: texto(datos, "estrategia"),
  aportacion: texto(datos, "aportacion"),
  periodicidad: texto(datos, "periodicidad"),
  inicio: texto(datos, "inicio"),
  fin: texto(datos, "fin"),
  origenId: texto(datos, "origen"),
  sugerido: texto(datos, "sugerido"),
  despues: datos.has("despues"),
});

export async function crear(_: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  let id = "";
  const resultado = await guardar(async (db, p) => {
    id = await crearMeta(db, p.id, leerMeta(datos), hoy());
  });
  if (resultado.error) return resultado;
  redirect(`/metas/${id}`);
}

export async function editar(id: string, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await guardar((db, p) => editarMeta(db, p.id, id, leerMeta(datos), hoy()));
  if (resultado.error) return resultado;
  redirect(`/metas/${id}`);
}

/** HU-06 y HU-07. */
export async function cambiarEstado(id: string, a: EstadoMeta, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  return guardar((db, p) => cambiarEstadoMeta(db, p.id, id, a, hoy(), datos.has("anular")), "Listo.");
}
