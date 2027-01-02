import { esCero, formatearMonto, type Moneda } from "@/lib/dinero";
import { fechaCorta } from "@/lib/fechas";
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
  const { antes, despues } = c;
  if (c.accion === "Alta" || c.accion === "Reversion") return [despues?.estado_transaccion === "Planeada" ? `Se anotó, para el ${fechaCorta(despues.fecha_esperada!)}, por ${formatearMonto(despues.monto_esperado!, moneda)}.` : "Se registró."];
  if (!antes || !despues) return [];
  if (c.entidad === "cuenta_por_cobrar") {
    if (!despues.estado || despues.estado === antes.estado) return [];
    if (despues.estado !== "Condonada") return [`Lo que debe ${c.quien}: ${despues.estado === "Cobrada" ? "ya no falta nada" : despues.estado === "Parcial" ? "cobrado en parte" : "pendiente otra vez"}.`];
    const monto = despues.monto_condonado;
    return [`Se dio por perdido lo que debía ${c.quien}${monto && !esCero(monto) ? `: ${formatearMonto(monto, moneda)}` : ""}.`];
  }
  if (antes.estado_transaccion === "Planeada" && despues.estado_transaccion !== "Planeada") return [despues.estado_transaccion === "Anulada" ? "Se anuló: ya no iba a pasar." : "Se confirmó: ya pasó."];
  const esperado: string[] = [];
  // La bitácora solo guarda lo que cambió, y estos campos solo cambian en un planeado.
  if (antes.fecha_esperada !== despues.fecha_esperada) esperado.push(`Se cambió la fecha: antes ${fechaCorta(antes.fecha_esperada!)}, ahora ${fechaCorta(despues.fecha_esperada!)}.`);
  if (antes.monto_esperado !== despues.monto_esperado) esperado.push(`Se cambió el monto: antes ${formatearMonto(antes.monto_esperado!, moneda)}, ahora ${formatearMonto(despues.monto_esperado!, moneda)}.`);
  if (["producto_origen_id", "producto_destino_id", "tarjeta_id", "contraparte_id", "ambito", "responsable_miembro_id"].some((x) => (antes[x] ?? null) !== (despues[x] ?? null))) esperado.push("Se cambió la cuenta, la contraparte o de quién es.");
  if ((antes.servicio_id ?? null) !== (despues.servicio_id ?? null)) esperado.push(despues.servicio_id ? "Se ligó a un servicio." : "Se quitó de su servicio.");
  for (const [campo, a, de] of [["meta_financiera_id", "a una meta", "su meta"], ["concepto_presupuestal_id", "a un renglón del presupuesto", "su renglón del presupuesto"]] as const)
    if ((antes[campo] ?? null) !== (despues[campo] ?? null)) esperado.push(despues[campo] ? `Se ligó ${a}.` : `Se quitó de ${de}.`);
  const nombre = (campo: string, valor: string | null | undefined) =>
    !valor ? "vacío" : campo === "categoria_id" ? (categorias.get(valor) ?? "otra categoría") : `${CATALOGOS[campo]?.[valor] ?? valor}`;
  return esperado.concat(Object.keys(CAMPOS)
    .filter((campo) => (antes[campo] ?? null) !== (despues[campo] ?? null))
    .map((campo) => `${CAMPOS[campo]}: antes ${nombre(campo, antes[campo])}, ahora ${nombre(campo, despues[campo])}.`));
}
