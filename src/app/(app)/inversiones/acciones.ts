"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Db } from "@/db/tipos";
import { esNegativo, formatearMonto, sinSigno } from "@/lib/dinero";
import { hoy } from "@/lib/fechas";
import { intentar, leerPorcentajes, texto, type EstadoFormulario } from "@/lib/formularios";
import { conPerfil, type Perfil } from "@/lib/sesion";
import { crearInversion, editarInversion, valuarInversion, type DatosInversion } from "@/modules/productos/inversiones";
import { leerInstitucion } from "../cuentas/datos";

async function guardar(fn: (db: Db, perfil: Perfil) => Promise<string | void>): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil(fn));
  revalidatePath("/", "layout");
  return resultado;
}

const leerInversion = async (db: Db, datos: FormData): Promise<DatosInversion> => ({
  nombre: texto(datos, "nombre"),
  institucionId: await leerInstitucion(db, datos),
  liquidez: texto(datos, "liquidez"),
  riesgo: texto(datos, "riesgo"),
  titulares: leerPorcentajes(datos),
});

export async function crear(_: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  let id = "";
  const resultado = await guardar(async (db, p) => {
    ({ id } = await crearInversion(
      db,
      p.id,
      {
        ...(await leerInversion(db, datos)),
        tipo: texto(datos, "tipo"),
        moneda: texto(datos, "moneda"),
        modo: texto(datos, "modo"),
        capital: texto(datos, "capital"),
        valor: texto(datos, "valor"),
        fecha: texto(datos, "fecha"),
        cuentaId: texto(datos, "cuenta"),
        salio: texto(datos, "salio"),
      },
      hoy(),
    ));
  });
  if (resultado.error) return resultado;
  redirect(`/inversiones/${id}`);
}

export async function editar(id: string, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await guardar(async (db, p) => editarInversion(db, p.id, id, await leerInversion(db, datos)));
  if (resultado.error) return resultado;
  redirect(`/inversiones/${id}`);
}

export async function valuar(id: string, _: EstadoFormulario, datos: FormData) {
  return guardar(async (db, p) => {
    const ajuste = await valuarInversion(db, p.id, id, { valor: texto(datos, "valor"), fecha: texto(datos, "fecha") }, hoy());
    if (!ajuste) return "Vale lo mismo. Se guardó la fecha.";
    return `${esNegativo(ajuste.diferencia) ? "Bajó" : "Subió"} ${formatearMonto(sinSigno(ajuste.diferencia), ajuste.moneda)}.`;
  });
}
