import { errorDeBase } from "@/lib/errores";

/** Rechazos de la base en el presupuesto (0024). */
const POR_CODIGO: Record<string, string> = {
  SIFV1: "El presupuesto de ese mes está cerrado y ya no cambia. Si hace falta, reábrelo primero.",
  SIFV2: "Aún hay movimientos planeados en ese mes. Di qué pasa con cada uno antes de cerrarlo.",
  SIFV3: "Solo se puede reabrir el último mes que cerraste.",
  SIFV4: "Ese renglón del presupuesto no corresponde a este tipo de movimiento. Elige otro.",
};

export function mensajeDeError(error: unknown): string | null {
  const e = errorDeBase(error);
  if (e.constraint_name === "presupuesto_perfil_id_periodo_key") return "Ya hay un presupuesto de ese mes.";
  return POR_CODIGO[e.code ?? ""] ?? null;
}
