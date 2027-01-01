import { ErrorSif, errorDeBase } from "@/lib/errores";

export function mensajeDeError(error: unknown): string | null {
  if (error instanceof ErrorSif) return error.message;
  return errorDeBase(error).constraint_name === "ux_contraparte_nombre" ? "Ya hay una contraparte activa con ese nombre." : null;
}
