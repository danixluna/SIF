"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Db } from "@/db/tipos";
import { hoy } from "@/lib/fechas";
import { intentar, texto, type EstadoFormulario } from "@/lib/formularios";
import { conPerfil, type Perfil } from "@/lib/sesion";
import { soloMes, sumarMeses } from "@/modules/presupuesto/catalogos";
import { agregarConcepto, editarConcepto, generarPlaneadas, ponerAlCorriente, quitarConcepto, recuperarConcepto, type DatosConcepto, type Generadas } from "@/modules/presupuesto/conceptos";
import { agregarServicios, cerrarPresupuesto, crearPresupuesto, reabrirPresupuesto } from "@/modules/presupuesto/presupuestos";

async function guardar(fn: (db: Db, perfil: Perfil) => Promise<string | void>, listo?: string): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil(fn), listo);
  revalidatePath("/", "layout");
  return resultado;
}

const leerConcepto = (datos: FormData): DatosConcepto => ({
  tipo: texto(datos, "tipo"),
  nombre: texto(datos, "nombre"),
  monto: texto(datos, "monto"),
  categoriaId: texto(datos, "categoria"),
  deQuien: texto(datos, "de_quien"),
  periodicidad: texto(datos, "periodicidad"),
  fecha: texto(datos, "fecha"),
  soloEsteMes: datos.has("solo_este_mes"),
  productoId: texto(datos, "cuenta"),
  destinoId: texto(datos, "destino"),
  servicioId: texto(datos, "servicio"),
  deudaId: texto(datos, "deuda"),
  modalidad: texto(datos, "modalidad"),
  prioridad: texto(datos, "prioridad"),
  obligatorio: datos.has("obligatorio"),
});

/** HU-01. */
export async function crear(periodo: string, copiar: boolean): Promise<EstadoFormulario> {
  return guardar(async (db, p) => void (await crearPresupuesto(db, p.id, periodo, copiar, hoy())));
}

/** HU-02. */
export async function agregar(presupuestoId: string, periodo: string, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await guardar(async (db, p) => void (await agregarConcepto(db, p.id, presupuestoId, leerConcepto(datos))));
  if (resultado.error) return resultado;
  redirect(`/presupuesto?mes=${periodo}`);
}

/** HU-03. */
export async function editar(id: string, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await guardar((db, p) => editarConcepto(db, p.id, id, leerConcepto(datos)));
  if (resultado.error) return resultado;
  redirect(`/presupuesto/conceptos/${id}`);
}

/** HU-04. */
export async function quitar(id: string, periodo: string, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await guardar(async (db, p) => void (await quitarConcepto(db, p.id, id, datos.has("anular"))));
  if (resultado.error) return resultado;
  redirect(`/presupuesto?mes=${periodo}`);
}

export async function recuperar(id: string): Promise<EstadoFormulario> {
  return guardar((db, p) => recuperarConcepto(db, p.id, id), "Listo. Vuelve a estar en el plan.");
}

export async function agregarLosServicios(presupuestoId: string): Promise<EstadoFormulario> {
  return guardar(async (db, p) => {
    const { agregados, fuera } = await agregarServicios(db, p.id, presupuestoId);
    return [
      agregados === 1 ? "Se agregó 1 servicio." : `Se agregaron ${agregados} servicios.`,
      fuera.length > 0 && `Se cobra en dólares y falta un tipo de cambio en Cuentas: ${fuera.join(", ")}.`,
    ].filter(Boolean).join(" ");
  });
}

const contar = ({ anotados, pasados, sinCuenta }: Generadas) =>
  [
    anotados === 0 ? "No había nada por anotar." : anotados === 1 ? "Se anotó 1 movimiento." : `Se anotaron ${anotados} movimientos.`,
    pasados > 0 && `${pasados === 1 ? "1 fecha ya pasó" : `${pasados} fechas ya pasaron`}: si ya ocurrió, regístralo en Movimientos.`,
    sinCuenta.length > 0 && `Falta elegir la cuenta en: ${sinCuenta.join(", ")}.`,
  ].filter(Boolean).join(" ");

/** HU-05. */
export async function generar(presupuestoId: string, conceptoId?: string): Promise<EstadoFormulario> {
  return guardar(async (db, p) => contar(await generarPlaneadas(db, p.id, presupuestoId, hoy(), conceptoId)));
}

/** HU-02 y HU-03. */
export async function alCorriente(id: string): Promise<EstadoFormulario> {
  return guardar((db, p) => ponerAlCorriente(db, p.id, id, hoy()), "Listo, actualizado.");
}

/** HU-07. Cada decisión llega como "pendiente_<id>". */
export async function cerrar(periodo: string, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const decisiones = Object.fromEntries([...datos].filter(([c]) => c.startsWith("pendiente_")).map(([c, v]) => [c.slice(10), String(v)]));
  const resultado = await guardar((db, p) => cerrarPresupuesto(db, p.id, periodo, decisiones, hoy()));
  if (resultado.error) return resultado;
  redirect(`/presupuesto?mes=${Object.values(decisiones).includes("mover") ? sumarMeses(periodo, 1) : periodo}&cerrado=${periodo}`);
}

/** HU-08. */
export async function reabrir(id: string, periodo: string): Promise<EstadoFormulario> {
  return guardar((db, p) => reabrirPresupuesto(db, p.id, id), `Listo. ${soloMes(periodo).replace(/^./, (x) => x.toUpperCase())} está abierto otra vez.`);
}
