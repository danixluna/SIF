"use client";

import { Seleccion } from "@/components/seleccion";
import { fechaLarga } from "@/lib/fechas";
import type { OpcionServicio } from "@/modules/servicios/vinculo";

/** EP-10 HU-06: el servicio que se paga y cuál de sus pagos es. Envía `servicio` y `ocurrencia` (leerVinculo). */
export function SelectorServicio({
  servicios,
  elegido,
  alElegir,
  ocurrencia,
  setOcurrencia,
  actual,
}: {
  servicios: Pick<OpcionServicio, "id" | "nombre" | "proximos">[];
  elegido: string;
  alElegir: (id: string) => void;
  ocurrencia: string;
  setOcurrencia: (fecha: string) => void;
  /** Lo que ya tenía el movimiento, que no está entre los pagos sin anotar. */
  actual?: { servicioId: string; ocurrencia: string };
}) {
  const s = servicios.find((x) => x.id === elegido);
  const fechas = s ? [...new Set([...(actual?.servicioId === s.id && actual.ocurrencia ? [actual.ocurrencia] : []), ...s.proximos])].sort() : [];
  return (
    <>
      <Seleccion id="servicio" etiqueta="Es pago de un servicio (opcional)" opciones={servicios.map((x) => [x.id, x.nombre])} vacia="No" value={elegido} onChange={(e) => alElegir(e.target.value)} />
      {s && (
        <Seleccion id="ocurrencia" etiqueta="Cuál pago es" opciones={[...fechas.map((f): [string, string] => [f, `El del ${fechaLarga(f)}`]), ["", "Un cargo extra"]]} value={ocurrencia} onChange={(e) => setOcurrencia(e.target.value)} />
      )}
    </>
  );
}
