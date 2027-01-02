import { aEntero } from "@/lib/dinero";
import { cn } from "@/lib/utils";

/** Cuánto va de un total, de 0 a 100. Solo para dibujar. */
function porcentaje(va: string, total: string): number {
  const [v, t] = [aEntero(va), aEntero(total)];
  if (t <= 0n) return v > 0n ? 100 : 0;
  return Math.min(100, Math.max(0, Number((v * 1000n) / t) / 10));
}

/** Avance de lo que va contra lo que se espera. Sus cifras van escritas a un lado: la barra no dice nada que no esté en el texto. */
export const Barra = ({ va, total, excedido = false }: { va: string; total: string; excedido?: boolean }) => (
  <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-muted">
    <span className={cn("block h-full rounded-full", excedido ? "bg-destructive" : "bg-primary")} style={{ width: `${porcentaje(va, total)}%` }} />
  </span>
);
