import { esNegativo, formatearMonto, type Moneda } from "@/lib/dinero";
import { cn } from "@/lib/utils";
import type { MovimientoListado } from "@/modules/transacciones/consultas";

/**
 * El monto con su sentido (U-1): un gasto con −, un ingreso con + y una transferencia sin signo. Un ajuste lleva − si deja al hogar
 * con menos: baja lo que hay en una cuenta o sube lo que se debe. En una deuda, el destino es lo que sube (RT-02).
 */
export function Importe({ movimiento: m, valor = m.monto, className }: { movimiento: MovimientoListado; valor?: string; className?: string }) {
  const sale = m.tipo === "Gasto" || (m.tipo === "Ajuste" && (m.origen !== null) !== m.enDeuda);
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

/** En qué quedó un movimiento que se deshizo o se corrigió, o qué hace uno que deshace a otro (HU-10 y HU-12). */
export function marcaCorreccion(m: MovimientoListado): string | null {
  if (m.esReversion) return m.tipo === "Ingreso" ? "Devolución" : "Deshace otro";
  if (m.corregidoPor) return "Corregido";
  return m.deshecho && { todo: "Deshecho", parte: "Deshecho en parte" }[m.deshecho];
}

/** Entre monedas: lo que llegó al otro lado. */
export const llegada = (m: MovimientoListado) => (m.montoDestino && m.monedaDestino ? formatearMonto(m.montoDestino, m.monedaDestino as Moneda) : null);
