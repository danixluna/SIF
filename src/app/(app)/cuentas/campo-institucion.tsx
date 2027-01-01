"use client";

import { useState } from "react";
import { Campo } from "@/components/campo";
import { Seleccion } from "@/components/seleccion";
import { INSTITUCION_NUEVA } from "./constantes";

/** HU-10: se elige del catálogo o se agrega ahí mismo la que falta. */
export function CampoInstitucion({ instituciones, tipos, inicial = "" }: { instituciones: [string, string][]; tipos: [string, string][]; inicial?: string }) {
  const [elegida, setElegida] = useState(inicial);
  return (
    <>
      <Seleccion
        id="institucion"
        etiqueta="Institución"
        value={elegida}
        onChange={(e) => setElegida(e.target.value)}
        vacia="Elige una"
        opciones={[...instituciones, [INSTITUCION_NUEVA, "Otra (agregar)"]]}
        required
      />
      {elegida === INSTITUCION_NUEVA && (
        <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2">
          <Campo id="institucion_nombre" etiqueta="Nombre de la institución" maxLength={100} required />
          <Seleccion id="institucion_tipo" etiqueta="Qué es" opciones={tipos} />
          <p className="text-xs text-muted-foreground sm:col-span-2">Se agrega al catálogo, que es común a todos los perfiles de SIF. Escribe solo el nombre de la institución.</p>
        </div>
      )}
    </>
  );
}
