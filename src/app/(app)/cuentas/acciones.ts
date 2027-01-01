"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Db } from "@/db/tipos";
import { esNegativo, formatearMonto, sinSigno } from "@/lib/dinero";
import { hoy } from "@/lib/fechas";
import { intentar, leerPorcentajes, texto, type EstadoFormulario } from "@/lib/formularios";
import { conPerfil, type Perfil } from "@/lib/sesion";
import { crearApartado, moverDinero, renombrarApartado } from "@/modules/productos/apartados";
import { configurarRendimiento, crearCuenta, desactivarProducto, editarCuenta, reactivarProducto } from "@/modules/productos/cuentas";
import { cuadrarSaldo } from "@/modules/productos/cuadrar";
import { agregarInstitucion } from "@/modules/productos/instituciones";
import { guardarTipoCambio } from "@/modules/productos/tipoCambio";
import { INSTITUCION_NUEVA } from "./constantes";

async function guardar(fn: (db: Db, perfil: Perfil) => Promise<string | void>, listo?: string): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil(fn), listo);
  revalidatePath("/cuentas", "layout");
  return resultado;
}

/** La elegida, o la que se agrega en el mismo formulario (HU-10). */
async function leerInstitucion(db: Db, datos: FormData): Promise<string> {
  const id = texto(datos, "institucion");
  return id === INSTITUCION_NUEVA ? agregarInstitucion(db, texto(datos, "institucion_nombre"), texto(datos, "institucion_tipo")) : id;
}

export async function crear(_: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  let id = "";
  const resultado = await guardar(async (db, p) => {
    id = await crearCuenta(
      db,
      p.id,
      {
        nombre: texto(datos, "nombre"),
        tipoCuenta: texto(datos, "tipo"),
        institucionId: await leerInstitucion(db, datos),
        moneda: texto(datos, "moneda"),
        titulares: leerPorcentajes(datos),
        saldoInicial: texto(datos, "saldo"),
        fechaSaldo: texto(datos, "fecha"),
      },
      hoy(),
    );
  });
  if (resultado.error) return resultado;
  redirect(`/cuentas/${id}`);
}

export async function editar(id: string, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await guardar(async (db, p) =>
    editarCuenta(db, p.id, id, { nombre: texto(datos, "nombre"), institucionId: await leerInstitucion(db, datos), titulares: leerPorcentajes(datos) }),
  );
  if (resultado.error) return resultado;
  redirect(`/cuentas/${id}`);
}

export async function guardarRendimiento(id: string, _: EstadoFormulario, datos: FormData) {
  return guardar(
    (db, p) =>
      configurarRendimiento(db, p.id, id, {
        genera: datos.has("genera"),
        tasa: texto(datos, "tasa"),
        modelo: texto(datos, "modelo"),
        periodicidad: texto(datos, "periodicidad"),
        base: texto(datos, "base"),
      }),
    "Guardado.",
  );
}

/** HU-03, para una cuenta o un apartado. */
export async function desactivar(id: string) {
  return guardar((db, p) => desactivarProducto(db, p.id, id));
}

export async function reactivar(id: string) {
  return guardar((db, p) => reactivarProducto(db, p.id, id));
}

export async function nuevoApartado(cuentaId: string, _: EstadoFormulario, datos: FormData) {
  return guardar(async (db, p) => void (await crearApartado(db, p.id, cuentaId, { nombre: texto(datos, "apartado"), monto: texto(datos, "reservar") }, hoy())), "Apartado creado.");
}

export async function renombrar(id: string, _: EstadoFormulario, datos: FormData) {
  return guardar((db, p) => renombrarApartado(db, p.id, id, texto(datos, "nombre")), "Guardado.");
}

export async function mover(cuentaId: string, _: EstadoFormulario, datos: FormData) {
  return guardar(
    (db, p) => moverDinero(db, p.id, cuentaId, { origenId: texto(datos, "de"), destinoId: texto(datos, "a"), monto: texto(datos, "monto"), fecha: texto(datos, "fecha_mover") }, hoy()),
    "Dinero movido.",
  );
}

export async function cuadrar(_: EstadoFormulario, datos: FormData) {
  return guardar(async (db, p) => {
    const ajuste = await cuadrarSaldo(db, p.id, texto(datos, "producto"), { saldoReal: texto(datos, "saldo_real"), fecha: texto(datos, "fecha_cuadre"), nota: texto(datos, "nota") }, hoy());
    if (!ajuste) return "Ya cuadraba; no se registró nada.";
    return `Se registró un ajuste de ${esNegativo(ajuste.diferencia) ? "−" : "+"}${formatearMonto(sinSigno(ajuste.diferencia), ajuste.moneda)}.`;
  });
}

export async function tipoCambio(_: EstadoFormulario, datos: FormData) {
  return guardar((db, p) => guardarTipoCambio(db, p.id, texto(datos, "fecha_cambio"), texto(datos, "mxn_por_usd"), hoy()), "Guardado.");
}
