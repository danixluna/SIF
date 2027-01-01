"use server";

import { revalidatePath } from "next/cache";
import type { Db } from "@/db/tipos";
import { intentar, texto, type EstadoFormulario } from "@/lib/formularios";
import { conPerfil, type Perfil } from "@/lib/sesion";
import { desactivarTarjeta, editarTarjeta, reactivarTarjeta, registrarTarjeta } from "@/modules/tarjetas/tarjetas";

async function guardar(fn: (db: Db, perfil: Perfil) => Promise<void>, listo?: string): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil(fn), listo);
  revalidatePath("/tarjetas");
  return resultado;
}

const leer = (datos: FormData) => ({ miembroId: texto(datos, "miembro"), terminacion: texto(datos, "terminacion"), alias: texto(datos, "alias") });

export async function registrar(_: EstadoFormulario, datos: FormData) {
  return guardar(
    async (db, p) => void (await registrarTarjeta(db, p.id, { ...leer(datos), productoId: texto(datos, "producto"), tipo: texto(datos, "tipo"), modalidad: texto(datos, "modalidad") })),
    "Tarjeta registrada.",
  );
}

export async function editar(id: string, _: EstadoFormulario, datos: FormData) {
  return guardar((db, p) => editarTarjeta(db, p.id, id, leer(datos)), "Guardado.");
}

export async function desactivar(id: string) {
  return guardar((db, p) => desactivarTarjeta(db, p.id, id));
}

export async function reactivar(id: string) {
  return guardar((db, p) => reactivarTarjeta(db, p.id, id));
}
