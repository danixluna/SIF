import { fechaLarga } from "@/lib/fechas";
import type { Regla } from "@/modules/reparto/reglas";

/** Qué pasa con las reglas al cambiar los miembros (EP-1 HU-05 y HU-07). */
export function AvisoRegla({ hoy, reglas }: { hoy: string; reglas: Regla[] }) {
  const programadas = reglas.filter((r) => r.vigenteDesde > hoy);
  return (
    <p className="text-sm text-muted-foreground">
      El reparto nuevo rige desde hoy, {fechaLarga(hoy)}. Los movimientos anteriores no cambian.
      {programadas.length > 0 &&
        ` Se quita lo programado para después (${programadas.map((r) => fechaLarga(r.vigenteDesde)).join(", ")}), porque no considera este cambio.`}
    </p>
  );
}
