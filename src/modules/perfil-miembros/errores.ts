/** Mensajes para la persona de los rechazos de la base en usuario, perfil, miembros, categorías y reparto (0002, 0006 y 0011). */
import { ErrorSif, errorDeBase } from "@/lib/errores";

const POR_CODIGO: Record<string, string> = {
  SIFK1: "Las categorías tienen máximo dos niveles: una subcategoría no puede tener subcategorías.",
  SIFK2: "Una subcategoría solo puede aplicar a lo que también aplica su categoría padre.",
  SIFM1: "El perfil necesita un miembro Principal activo.",
  SIFS4: "Los porcentajes de la regla de reparto deben sumar 100 %.",
  SIFU1: "El nombre de usuario no se puede cambiar.",
};

const POR_RESTRICCION: Record<string, string> = {
  ux_usuario_nombre: "Ese nombre de usuario ya está ocupado. Elige otro.",
  ux_miembro_nombre: "Ya hay un miembro activo con ese nombre.",
  ux_categoria_nombre: "Ya hay una categoría activa con ese nombre en ese nivel.",
  perfil_financiero_usuario_unico: "Ya tienes un perfil financiero.",
};

/** El mensaje que corresponde al error, o null si no es un rechazo conocido (hay que dejarlo pasar). */
export function mensajeDeError(error: unknown): string | null {
  if (error instanceof ErrorSif) return error.message;
  const e = errorDeBase(error);
  if (e.code === "SIFM2") return `No se puede desactivar: es titular de ${e.detail}. Cambia al titular o desactiva eso primero.`;
  if (e.code === "23505") return POR_RESTRICCION[e.constraint_name ?? ""] ?? null;
  return POR_CODIGO[e.code ?? ""] ?? null;
}
