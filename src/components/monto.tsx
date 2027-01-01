import { esNegativo, formatearMonto, type Moneda } from "@/lib/dinero";
import { cn } from "@/lib/utils";

export const Monto = ({ valor, moneda, className }: { valor: string; moneda: Moneda; className?: string }) => (
  <span className={cn("whitespace-nowrap tabular-nums", esNegativo(valor) && "text-destructive", className)}>{formatearMonto(valor, moneda)}</span>
);

/** Cifras con su nombre, una junto a otra. */
export function Cifras({ cifras, moneda }: { cifras: [nombre: string, valor: string][]; moneda: Moneda }) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-x-6 gap-y-4">
      {cifras.map(([nombre, valor]) => (
        <div key={nombre}>
          <dt className="text-sm text-muted-foreground">{nombre}</dt>
          <dd className="text-lg font-semibold">
            <Monto valor={valor} moneda={moneda} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
