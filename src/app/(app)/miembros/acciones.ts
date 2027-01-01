"use server";

import { redirect } from "next/navigation";
import { hoy } from "@/lib/fechas";
import { intentar, leerPorcentajes, texto, type EstadoFormulario } from "@/lib/formularios";
import { conPerfil } from "@/lib/sesion";
import { agregarMiembro, desactivarMiembro, editarMiembro, reactivarMiembro, type DatosMiembro, type Rol } from "@/modules/perfil-miembros/miembros";

const ROLES: Rol[] = ["Principal", "Pareja", "Otro"];

function leerMiembro(datos: FormData): DatosMiembro {
  return {
    nombre: texto(datos, "nombre"),
    rol: ROLES.find((r) => r === texto(datos, "rol")) ?? "Otro",
    rfc: texto(datos, "rfc"),
    regimenFiscal: texto(datos, "regimen_fiscal"),
    ocupacion: texto(datos, "ocupacion"),
  };
}

async function yVolver(resultado: EstadoFormulario): Promise<EstadoFormulario> {
  if (resultado.error) return resultado;
  redirect("/perfil");
}

export async function agregar(_: EstadoFormulario, datos: FormData) {
  return yVolver(await intentar(async () => void (await conPerfil((db, p) => agregarMiembro(db, p.id, leerMiembro(datos), leerPorcentajes(datos), hoy())))));
}

export async function editar(id: string, _: EstadoFormulario, datos: FormData) {
  return yVolver(await intentar(() => conPerfil((db, p) => editarMiembro(db, p.id, id, leerMiembro(datos)))));
}

export async function desactivar(id: string, _: EstadoFormulario, datos: FormData) {
  return yVolver(await intentar(() => conPerfil((db, p) => desactivarMiembro(db, p.id, id, leerPorcentajes(datos), hoy()))));
}

export async function reactivar(id: string, _: EstadoFormulario, datos: FormData) {
  return yVolver(await intentar(() => conPerfil((db, p) => reactivarMiembro(db, p.id, id, leerPorcentajes(datos), hoy()))));
}
