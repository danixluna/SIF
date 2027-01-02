import { Enlace } from "@/components/enlace";
import { fechaCorta } from "@/lib/fechas";

/** Si la cuenta se cuadró después del movimiento, ese ajuste pudo compensar el error: corregirlo lo contaría dos veces. */
export function AvisoAjustes({ ajustes }: { ajustes: { id: string; cuenta: string; fecha: string }[] }) {
  if (ajustes.length === 0) return null;
  return (
    <div className="grid gap-1 rounded-md border border-primary/30 bg-accent/50 px-3 py-2 text-sm">
      <p>Después de este movimiento ajustaste el saldo. Si fue para compensar este mismo error, deshaz también ese ajuste, o se contará dos veces:</p>
      <ul className="flex flex-wrap gap-x-4">
        {ajustes.map((a) => (
          <li key={a.id}>
            <Enlace href={`/movimientos/${a.id}`}>
              {a.cuenta}, {fechaCorta(a.fecha)}
            </Enlace>
          </li>
        ))}
      </ul>
    </div>
  );
}
