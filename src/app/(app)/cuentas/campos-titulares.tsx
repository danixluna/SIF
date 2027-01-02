"use client";

import { useState } from "react";
import { CamposReparto } from "@/components/campos-reparto";
import { Seleccion } from "@/components/seleccion";

const VARIOS = "varios";

/** HU-01: de una persona al 100 %, o mancomunada con el reparto predeterminado como propuesta. */
export function CamposTitulares({
  etiqueta = "De quién es",
  miembros,
  actuales,
  propuesta,
}: {
  etiqueta?: string;
  miembros: { id: string; nombre: string; principal: boolean }[];
  /** Porcentaje de cada titular de hoy, al editar. */
  actuales?: Record<string, string>;
  propuesta?: Record<string, string>;
}) {
  const [unico] = actuales && Object.keys(actuales).length === 1 ? Object.keys(actuales) : [undefined];
  const [quien, setQuien] = useState(unico ?? (actuales ? VARIOS : miembros[0]!.id));
  const inicial = actuales && !unico ? Object.fromEntries(miembros.map((m) => [m.id, actuales[m.id] ?? "0"])) : propuesta;
  return (
    <>
      <Seleccion
        id="titular"
        etiqueta={etiqueta}
        value={quien}
        onChange={(e) => setQuien(e.target.value)}
        opciones={[...miembros.map((m): [string, string] => [m.id, m.nombre]), ...(miembros.length > 1 ? [[VARIOS, "De varias personas (mancomunada)"] as [string, string]] : [])]}
      />
      {quien === VARIOS ? (
        <div className="grid gap-2">
          <CamposReparto integrantes={miembros} inicial={inicial} />
          {miembros.length > 2 && <p className="text-xs text-muted-foreground">Pon 0 a quien no sea titular.</p>}
        </div>
      ) : (
        <input type="hidden" name={`pct_${quien}`} value="100" />
      )}
    </>
  );
}
