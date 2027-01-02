/** Mensajes para la persona de los rechazos de la base en cuentas, apartados, tarjetas e instituciones (0003 y 0013), y en compras a meses (0019). */
import { ErrorSif, errorDeBase } from "@/lib/errores";

const POR_CODIGO: Record<string, string> = {
  SIFP2: "Una cuenta Individual tiene un titular y una Mancomunada, dos o más.",
  SIFP3: "Los porcentajes de los titulares deben sumar 100 %.",
  SIFP5: "Una tarjeta de débito carga a una cuenta; una de crédito o adicional, a una deuda de tarjeta de crédito.",
  SIFP7: "Ya hay uno activo con ese nombre. Usa otro para distinguirlos.",
  SIFPA: "La cuenta de ese apartado está inactiva. Reactívala primero.",
  SIFQ1: "Esa compra a meses no corresponde con su tarjeta o su movimiento. Revisa la tarjeta, el monto y la fecha.",
  SIFN1: "Escribe el nombre de la institución, de hasta 100 caracteres.",
};

const POR_RESTRICCION: Record<string, string> = {
  ux_tarjeta_terminacion: "Esa tarjeta ya está registrada: hay una activa del mismo producto, con la misma modalidad y los mismos 4 dígitos.",
  apartado_saldo_actual_check: "Un apartado no puede quedar con saldo negativo.",
};

export function mensajeDeError(error: unknown): string | null {
  if (error instanceof ErrorSif) return error.message;
  const e = errorDeBase(error);
  if (e.code === "SIFP8") return "Para desactivarlo o archivarlo, su saldo debe quedar en 0. Mueve el dinero o cuadra el saldo primero.";
  if (e.code === "SIFP9") return `Primero desactiva sus apartados: ${e.detail}.`;
  return POR_CODIGO[e.code ?? ""] ?? POR_RESTRICCION[e.constraint_name ?? ""] ?? null;
}
