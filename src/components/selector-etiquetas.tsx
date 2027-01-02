"use client";

import { useState } from "react";
import { Campo } from "@/components/campo";
import { normalizar } from "@/lib/texto";

const A_LA_VISTA = 8;

/** EP-10 HU-13: varias etiquetas, de las que ya se usan o nuevas. Envía `con_etiquetas` y un `etiqueta` por cada una (leerEtiquetas). */
export function SelectorEtiquetas({ existentes, inicial = [] }: { existentes: string[]; inicial?: string[] }) {
  const [elegidas, setElegidas] = useState(inicial);
  const [texto, setTexto] = useState("");
  const tiene = (nombre: string) => elegidas.some((e) => normalizar(e) === normalizar(nombre));
  const agregar = (nombre: string) => {
    const limpio = nombre.trim();
    if (limpio && !tiene(limpio)) setElegidas([...elegidas, existentes.find((e) => normalizar(e) === normalizar(limpio)) ?? limpio]);
    setTexto("");
  };
  const buscado = normalizar(texto);
  const sugeridas = existentes.filter((e) => !tiene(e) && normalizar(e).includes(buscado)).slice(0, A_LA_VISTA);
  const pastilla = "max-w-full truncate rounded-full border px-3 py-1 text-sm hover:bg-accent";
  return (
    <div role="group" aria-label="Etiquetas" className="grid min-w-0 gap-2">
      <input type="hidden" name="con_etiquetas" value="1" />
      {elegidas.map((e) => (
        <input key={e} type="hidden" name="etiqueta" value={e} />
      ))}
      {/* Lo que se escribió y no se agregó también se guarda. */}
      <Campo
        id="etiqueta_nueva"
        etiqueta="Etiquetas (opcional)"
        ayuda="Para encontrar juntos varios movimientos, como “viaje a Oaxaca”. Escribe una y pulsa Enter."
        autoComplete="off"
        maxLength={40}
        value={texto}
        onChange={(e) => (e.target.value.endsWith(",") ? agregar(e.target.value.slice(0, -1)) : setTexto(e.target.value))}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !buscado) return;
          e.preventDefault(); // Enter agrega; no envía el formulario.
          agregar(texto);
        }}
      />
      {(elegidas.length > 0 || sugeridas.length > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {elegidas.map((e) => (
            <button key={e} type="button" className={`${pastilla} border-primary bg-accent font-medium`} aria-label={`Quitar la etiqueta ${e}`} onClick={() => setElegidas(elegidas.filter((x) => x !== e))}>
              {e} ×
            </button>
          ))}
          {sugeridas.map((e) => (
            <button key={e} type="button" className={`${pastilla} text-muted-foreground`} aria-label={`Agregar la etiqueta ${e}`} onClick={() => agregar(e)}>
              + {e}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
