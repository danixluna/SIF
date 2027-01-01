"use client";

import { useState } from "react";
import { Campo } from "@/components/campo";
import { Seleccion } from "@/components/seleccion";

type Opciones = [string, string][];

/** HU-04. */
export function CamposRendimiento({
  genera: inicial,
  tasa,
  modelo,
  periodicidad,
  base,
  opciones,
}: {
  genera: boolean;
  tasa?: string;
  modelo?: string;
  periodicidad?: string;
  base?: string;
  opciones: { modelos: Opciones; periodicidades: Opciones; bases: Opciones };
}) {
  const [genera, setGenera] = useState(inicial);
  return (
    <>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="genera" className="size-4 accent-primary" checked={genera} onChange={(e) => setGenera(e.target.checked)} />
        Esta cuenta genera rendimiento
      </label>
      {genera && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo id="tasa" etiqueta="Tasa anual (%)" inputMode="decimal" autoComplete="off" defaultValue={tasa} required />
          <Seleccion id="modelo" etiqueta="Se paga sobre" opciones={opciones.modelos} defaultValue={modelo} />
          <Seleccion id="periodicidad" etiqueta="Pago" opciones={opciones.periodicidades} defaultValue={periodicidad} />
          <Seleccion id="base" etiqueta="Se calcula con" opciones={opciones.bases} defaultValue={base} />
        </div>
      )}
    </>
  );
}
