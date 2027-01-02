import { errorDeBase } from "@/lib/errores";

/** Rechazos de la base en metas (0009 y 0024). */
const POR_CODIGO: Record<string, string> = {
  SIFA2: "Eso dejaría la meta con menos de cero. Si es un retiro mayor a lo que lleva, guárdalo sin ligarlo a la meta.",
  SIFM3: "Esa meta ya tiene movimientos: elige un destino en la misma moneda.",
  SIFM4: "Ese movimiento no entra ni sale de la cuenta de la meta. Elige otra meta o ninguna.",
  SIFM5: "Ese movimiento está en otra moneda que la meta.",
  SIFM6: "Este movimiento ya se corrigió o se deshizo: su meta no cambia.",
};

export const mensajeDeError = (error: unknown): string | null => POR_CODIGO[errorDeBase(error).code ?? ""] ?? null;
