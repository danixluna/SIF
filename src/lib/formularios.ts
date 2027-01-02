import { traducirError } from "@/modules/transacciones/errores";
import { mensajeDeRechazo } from "./mensajes";

/** Lo que una acción le devuelve a su formulario. */
export interface EstadoFormulario {
  error?: string;
  /** Con el error: a dónde ir a verlo. */
  enlace?: string;
  listo?: string;
}

export type Accion = (estado: EstadoFormulario, datos: FormData) => Promise<EstadoFormulario>;

/** Corre la acción (que puede devolver su propio mensaje de éxito) y convierte un rechazo conocido en un mensaje; lo inesperado (y los redirect) sigue su camino. */
export async function intentar(fn: () => Promise<string | void>, listo?: string): Promise<EstadoFormulario> {
  try {
    return { listo: (await fn()) ?? listo };
  } catch (error) {
    const mensaje = mensajeDeRechazo(error);
    const enlazada = traducirError(error)?.transaccionEnlazada;
    if (mensaje) return enlazada ? { error: mensaje, enlace: `/movimientos/${enlazada}` } : { error: mensaje };
    throw error;
  }
}

export const texto = (datos: FormData, campo: string) => String(datos.get(campo) ?? "");

/** Porcentajes del formulario: campos "pct_<id del miembro>". */
export function leerPorcentajes(datos: FormData): Record<string, string> {
  return Object.fromEntries([...datos].filter(([campo]) => campo.startsWith("pct_")).map(([campo, valor]) => [campo.slice(4), String(valor)]));
}

/** Lo que envía <SelectorContraparte> con ese prefijo. */
export const leerContraparte = (datos: FormData, prefijo: string) => ({
  id: texto(datos, `${prefijo}_id`),
  nombre: texto(datos, `${prefijo}_nombre`),
  tipo: texto(datos, `${prefijo}_tipo`),
});
