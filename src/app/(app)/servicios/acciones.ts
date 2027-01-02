"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Db } from "@/db/tipos";
import { hoy } from "@/lib/fechas";
import { intentar, leerContraparte, texto, type EstadoFormulario } from "@/lib/formularios";
import { conPerfil, type Perfil } from "@/lib/sesion";
import { actualizarPlaneados, crearServicio, darDeBaja, editarServicio, reactivarServicio, type DatosServicio } from "@/modules/servicios/servicios";

async function guardar(fn: (db: Db, perfil: Perfil) => Promise<string | void>, listo?: string): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil(fn), listo);
  revalidatePath("/", "layout");
  return resultado;
}

const leerServicio = (datos: FormData): DatosServicio => ({
  nombre: texto(datos, "nombre"),
  proveedor: leerContraparte(datos, "proveedor"),
  tipo: texto(datos, "tipo"),
  importe: texto(datos, "importe"),
  moneda: texto(datos, "moneda"),
  fechaPago: texto(datos, "fecha_pago"),
  periodicidad: texto(datos, "periodicidad"),
  productoId: texto(datos, "producto"),
  categoriaId: texto(datos, "categoria"),
  metodoPago: texto(datos, "metodo"),
  deQuien: texto(datos, "de_quien"),
  necesidad: texto(datos, "necesidad"),
  fechaContratacion: texto(datos, "contratacion"),
  contrato: texto(datos, "contrato"),
  fechaFinContrato: texto(datos, "fin_contrato"),
  plazoMinimo: texto(datos, "plazo_minimo"),
  renovacionAutomatica: datos.has("renovacion"),
  penalizable: datos.has("penalizable"),
  condicionesCancelacion: texto(datos, "condiciones"),
  calculoPenalizacion: texto(datos, "penalizacion"),
});

export async function crear(_: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  let id = "";
  const resultado = await guardar(async (db, p) => {
    id = await crearServicio(db, p.id, leerServicio(datos));
  });
  if (resultado.error) return resultado;
  redirect(`/servicios/${id}`);
}

export async function editar(id: string, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await guardar((db, p) => editarServicio(db, p.id, id, leerServicio(datos)));
  if (resultado.error) return resultado;
  redirect(`/servicios/${id}`);
}

/** HU-02. */
export async function actualizar(id: string) {
  return guardar(async (db, p) => {
    const n = await actualizarPlaneados(db, p.id, id, hoy());
    return n === 1 ? "Se actualizó 1 pago planeado." : `Se actualizaron ${n} pagos planeados.`;
  });
}

/** HU-03. */
export async function darBaja(id: string, _: EstadoFormulario, datos: FormData) {
  return guardar((db, p) => darDeBaja(db, p.id, id, datos.has("anular")), "Listo. Su historial se conserva.");
}

/** HU-07. */
export async function reactivar(id: string) {
  return guardar((db, p) => reactivarServicio(db, p.id, id), "Listo. Vuelve a estar activo.");
}
