import { esNegativo, formatearMonto, type Moneda } from "@/lib/dinero";
import { cn } from "@/lib/utils";
import type { MovimientoListado } from "@/modules/transacciones/consultas";

/** El monto con su sentido: lo que sale con −, lo que entra con +, y una transferencia sin signo. */
export function Importe({ movimiento: m, valor = m.monto, className }: { movimiento: MovimientoListado; valor?: string; className?: string }) {
  const sale = m.tipo === "Gasto" || (m.tipo === "Ajuste" && m.origen !== null);
  const signo = m.tipo === "Transferencia" || esNegativo(valor) ? "" : sale ? "−" : "+";
  return (
    <span className={cn("whitespace-nowrap tabular-nums", className)}>
      {signo}
      {formatearMonto(valor, m.moneda)}
    </span>
  );
}

/** Qué fue, en pocas palabras: con quién, en qué o de dónde a dónde. */
export function tituloMovimiento(m: MovimientoListado): string {
  if (m.tipo === "Transferencia") return `De ${m.origen} a ${m.destino}`;
  if (m.tipo === "Ajuste") return `Ajuste de ${m.destino ?? m.origen}`;
  if (m.esCobro) return `${m.contraparte} te pagó`;
  return m.contraparte ?? m.categoria ?? m.tipo;
}

/** Entre monedas: lo que llegó al otro lado. */
export const llegada = (m: MovimientoListado) => (m.montoDestino && m.monedaDestino ? formatearMonto(m.montoDestino, m.monedaDestino as Moneda) : null);
