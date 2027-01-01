import { mensajeDeError } from "@/modules/perfil-miembros/errores";

/** Lo que una acción le devuelve a su formulario. */
export interface EstadoFormulario {
  error?: string;
  listo?: string;
}

export type Accion = (estado: EstadoFormulario, datos: FormData) => Promise<EstadoFormulario>;

/** Corre la acción y convierte un rechazo conocido en un mensaje; lo inesperado (y los redirect) sigue su camino. */
export async function intentar(fn: () => Promise<void>, listo?: string): Promise<EstadoFormulario> {
  try {
    await fn();
    return { listo };
  } catch (error) {
    const mensaje = mensajeDeError(error);
    if (mensaje) return { error: mensaje };
    throw error;
  }
}

export const texto = (datos: FormData, campo: string) => String(datos.get(campo) ?? "");

/** Porcentajes del formulario: campos "pct_<id del miembro>". */
export function leerPorcentajes(datos: FormData): Record<string, string> {
  return Object.fromEntries([...datos].filter(([campo]) => campo.startsWith("pct_")).map(([campo, valor]) => [campo.slice(4), String(valor)]));
}
