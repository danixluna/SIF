"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Db } from "@/db/tipos";
import { formatearMonto, paraCampo } from "@/lib/dinero";
import { hoy } from "@/lib/fechas";
import { intentar, leerContraparte, leerPorcentajes, texto, type EstadoFormulario } from "@/lib/formularios";
import { mensajeDeRechazo } from "@/lib/mensajes";
import { conPerfil, type Perfil } from "@/lib/sesion";
import { adelantarCompra, quitarCompra, registrarCompraEmpezada } from "@/modules/deudas/comprasMeses";
import { crearDeuda, editarDeuda, registrarCargo, sugerirPago, type DatosDeuda } from "@/modules/deudas/deudas";
import { confirmarEstadoCuenta } from "@/modules/deudas/estadosCuenta";
import { desactivarProducto, reactivarProducto } from "@/modules/productos/cuentas";

async function guardar(fn: (db: Db, perfil: Perfil) => Promise<string | void>, listo?: string): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil(fn), listo);
  revalidatePath("/", "layout");
  return resultado;
}

const leerDeuda = (datos: FormData): DatosDeuda => ({
  nombre: texto(datos, "nombre"),
  contraparte: leerContraparte(datos, "contraparte"),
  titulares: leerPorcentajes(datos),
  fechaVencimiento: texto(datos, "vencimiento"),
  pagoEsperado: texto(datos, "pago_esperado"),
  periodicidad: texto(datos, "periodicidad"),
  generaIntereses: datos.has("genera_intereses"),
  tasa: texto(datos, "tasa"),
  montoOriginal: datos.has("monto_original") ? texto(datos, "monto_original") : undefined,
  pagadoAntes: datos.has("pagado_antes") ? texto(datos, "pagado_antes") : undefined,
  ciclo: texto(datos, "ciclo"),
  cicloDias: texto(datos, "ciclo_dias"),
  corteReferencia: texto(datos, "corte_referencia"),
  diasParaPagar: texto(datos, "dias_para_pagar"),
  diaCorte: texto(datos, "dia_corte"),
  diaLimite: texto(datos, "dia_limite"),
  limiteCredito: texto(datos, "limite_credito"),
  cortes: texto(datos, "cortes"),
});

export async function crear(_: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  let id = "";
  const resultado = await guardar(async (db, p) => {
    id = await crearDeuda(
      db,
      p.id,
      {
        ...leerDeuda(datos),
        tipo: texto(datos, "tipo"),
        moneda: texto(datos, "moneda"),
        saldoInicial: texto(datos, "saldo"),
        fechaSaldo: texto(datos, "fecha"),
        fechaOrigen: texto(datos, "fecha_origen"),
        cantidadPagos: texto(datos, "cantidad_pagos"),
      },
      hoy(),
    );
  });
  if (resultado.error) return resultado;
  redirect(`/deudas/${id}`);
}

export async function editar(id: string, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await guardar((db, p) => editarDeuda(db, p.id, id, leerDeuda(datos), hoy()));
  if (resultado.error) return resultado;
  redirect(`/deudas/${id}`);
}

/** P-13a: solo calcula; la persona decide si lo usa. */
export async function calcularPago(datos: { saldo: string; tasa: string; periodicidad: string; cantidadPagos: string }): Promise<{ pago?: string; error?: string }> {
  try {
    return { pago: paraCampo(await conPerfil((db) => sugerirPago(db, datos))) };
  } catch (error) {
    const mensaje = mensajeDeRechazo(error);
    if (mensaje) return { error: mensaje };
    throw error;
  }
}

export async function cargo(id: string, _: EstadoFormulario, datos: FormData) {
  return guardar(async (db, p) => {
    const yaIncluido = datos.has("ya_incluido");
    const m = await registrarCargo(
      db,
      p.id,
      id,
      { clase: texto(datos, "clase"), monto: texto(datos, "monto_cargo"), fecha: texto(datos, "fecha_cargo"), yaIncluido, deQuien: texto(datos, "de_quien"), notas: texto(datos, "notas_cargo") },
      hoy(),
    );
    return `Se registró el cargo de ${formatearMonto(m.monto, m.moneda)}${yaIncluido ? ", sin cambiar lo que se debe" : ""}.`;
  });
}

export async function confirmar(id: string, _: EstadoFormulario, datos: FormData) {
  return guardar(
    (db, p) => confirmarEstadoCuenta(db, p.id, id, { minimo: texto(datos, "minimo"), sinIntereses: texto(datos, "sin_intereses"), saldoBanco: texto(datos, "saldo_banco") }),
    "Estado de cuenta confirmado.",
  );
}

/** T-3. Una deuda en ceros, o una tarjeta cancelada. */
export async function archivar(id: string) {
  return guardar((db, p) => desactivarProducto(db, p.id, id), "Se archivó.");
}

export async function recuperar(id: string) {
  return guardar((db, p) => reactivarProducto(db, p.id, id), "Se recuperó.");
}

/** T-1: una compra a meses que empezó antes de SIF. */
export async function compraEmpezada(id: string, _: EstadoFormulario, datos: FormData) {
  return guardar(async (db, p) => {
    const enSaldo = texto(datos, "en_saldo") !== "no";
    const { resto, moneda } = await registrarCompraEmpezada(
      db,
      p.id,
      id,
      { descripcion: texto(datos, "compra"), total: texto(datos, "total_compra"), meses: texto(datos, "meses_compra"), faltan: texto(datos, "faltan"), desde: texto(datos, "desde"), enSaldo },
      hoy(),
    );
    return enSaldo ? `Se registró. Faltan ${formatearMonto(resto, moneda)}, que ya estaban en lo que se debe.` : `Se registró y se sumaron ${formatearMonto(resto, moneda)} a lo que se debe.`;
  });
}

export async function adelantar(id: string) {
  return guardar((db, p) => adelantarCompra(db, p.id, id, hoy()), "Listo. Lo que falta se cobra en el próximo corte.");
}

export async function quitar(id: string) {
  return guardar((db, p) => quitarCompra(db, p.id, id), "Se quitó. Lo que se debe no cambió.");
}
