"use client";

import { useState } from "react";
import { SelectorServicio } from "@/components/selector-servicio";
import type { OpcionServicio } from "@/modules/servicios/vinculo";

/** EP-10 HU-06: ligar un gasto ya registrado con el servicio que paga. */
export function ServicioDelGasto({ servicios, actual }: { servicios: Pick<OpcionServicio, "id" | "nombre" | "proximos">[]; actual?: { servicioId: string; ocurrencia: string } }) {
  const [elegido, setElegido] = useState(actual?.servicioId ?? "");
  const [ocurrencia, setOcurrencia] = useState(actual?.ocurrencia ?? "");
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <SelectorServicio
        servicios={servicios}
        elegido={elegido}
        alElegir={(id) => {
          setElegido(id);
          setOcurrencia(id === actual?.servicioId ? actual.ocurrencia : (servicios.find((s) => s.id === id)?.proximos[0] ?? ""));
        }}
        ocurrencia={ocurrencia}
        setOcurrencia={setOcurrencia}
        actual={actual}
      />
    </div>
  );
}
