import { errorDeBase } from "@/lib/errores";

/** Rechazos de la base en servicios (0020) y etiquetas. */
export function mensajeDeError(error: unknown): string | null {
  return errorDeBase(error).constraint_name === "ux_servicio_nombre_activo" ? "Ya hay un servicio activo con ese nombre. Usa otro para distinguirlos." : null;
}
