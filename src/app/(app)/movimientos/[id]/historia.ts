import { esCero, formatearMonto, type Moneda } from "@/lib/dinero";
import { DECISIONES, MOTIVOS, NECESIDADES, RESULTADOS } from "@/modules/transacciones/catalogos";
import type { CambioBitacora } from "@/modules/transacciones/consultas";

/** Lo que cambia en un movimiento ya confirmado y cómo se nombra; lo demás de la bitácora es interno. */
const CAMPOS: Record<string, string> = {
  categoria_id: "Categoría",
  motivo: "Motivo",
  motivo_libre: "Detalle del motivo",
  tipo_decision: "Cómo se decidió",
  necesidad_percibida: "Qué tan necesario era",
  resultado_esperado: "Para qué",
  notas: "Notas",
};
const CATALOGOS: Record<string, Record<string, string>> = { motivo: MOTIVOS, tipo_decision: DECISIONES, necesidad_percibida: NECESIDADES, resultado_esperado: RESULTADOS };

/** HU-09: cada renglón de la bitácora en palabras. Vacío si no dice nada que le sirva a la persona. */
export function contarCambio(c: CambioBitacora, moneda: Moneda, categorias: Map<string, string>): string[] {
  if (c.accion === "Alta" || c.accion === "Reversion") return ["Se registró."];
  const { antes, despues } = c;
  if (!antes || !despues) return [];
  if (c.entidad === "cuenta_por_cobrar") {
    if (!despues.estado || despues.estado === antes.estado) return [];
    if (despues.estado !== "Condonada") return [`Lo que debe ${c.quien}: ${despues.estado === "Cobrada" ? "ya no falta nada" : despues.estado === "Parcial" ? "cobrado en parte" : "pendiente otra vez"}.`];
    const monto = despues.monto_condonado;
    return [`Se dio por perdido lo que debía ${c.quien}${monto && !esCero(monto) ? `: ${formatearMonto(monto, moneda)}` : ""}.`];
  }
  const nombre = (campo: string, valor: string | null | undefined) =>
    !valor ? "vacío" : campo === "categoria_id" ? (categorias.get(valor) ?? "otra categoría") : `${CATALOGOS[campo]?.[valor] ?? valor}`;
  return Object.keys(CAMPOS)
    .filter((campo) => (antes[campo] ?? null) !== (despues[campo] ?? null))
    .map((campo) => `${CAMPOS[campo]}: antes ${nombre(campo, antes[campo])}, ahora ${nombre(campo, despues[campo])}.`);
}
