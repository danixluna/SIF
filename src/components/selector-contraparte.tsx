"use client";

import { useState } from "react";
import { Campo } from "@/components/campo";
import { Seleccion } from "@/components/seleccion";
import { Button } from "@/components/ui/button";
import { normalizar } from "@/lib/texto";
import type { OpcionContraparte } from "@/modules/contrapartes/contrapartes";

const A_LA_VISTA = 6;

/**
 * EP-2 HU-06: buscar una contraparte o agregarla ahí mismo. Envía `<prefijo>_id`, o `<prefijo>_nombre` y `<prefijo>_tipo`
 * (leerContraparte); la nueva se crea al guardar lo demás.
 */
export function SelectorContraparte({ prefijo, etiqueta, ayuda, contrapartes, tipos, inicial }: { prefijo: string; etiqueta: string; ayuda?: string; contrapartes: OpcionContraparte[]; tipos: [string, string][]; /** Id de la que ya estaba elegida. */ inicial?: string | null }) {
  const [texto, setTexto] = useState("");
  const [elegida, setElegida] = useState<{ id?: string; nombre: string; activa: boolean } | null>(contrapartes.find((c) => c.id === inicial) ?? null);
  const buscado = normalizar(texto);
  const coincidencias = buscado ? contrapartes.filter((c) => normalizar(c.nombre).includes(buscado) || (c.alias && normalizar(c.alias).includes(buscado))) : [];
  const exacta = coincidencias.find((c) => normalizar(c.nombre) === buscado);

  if (elegida)
    return (
      <div role="group" aria-label={etiqueta} className="grid content-start gap-1.5">
        <span className="text-sm leading-none font-medium">{etiqueta}</span>
        <div className="flex min-h-9 items-center justify-between gap-3 rounded-md border bg-accent/50 py-1 pr-1 pl-3">
          <span className="min-w-0 text-sm break-words">{elegida.nombre}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => setElegida(null)}>
            Cambiar
          </Button>
        </div>
        {elegida.id ? (
          <>
            <input type="hidden" name={`${prefijo}_id`} value={elegida.id} />
            {!elegida.activa && <p className="text-xs text-muted-foreground">Está inactiva. Al guardar se reactiva.</p>}
          </>
        ) : (
          <>
            <input type="hidden" name={`${prefijo}_nombre`} value={elegida.nombre} />
            <Seleccion id={`${prefijo}_tipo`} etiqueta="Es nueva. ¿Qué es?" opciones={tipos} />
          </>
        )}
      </div>
    );
  return (
    <div className="grid content-start gap-1.5">
      <Campo
        id={`${prefijo}_nombre`}
        etiqueta={etiqueta}
        ayuda={buscado ? undefined : ayuda}
        placeholder="Busca o escribe un nombre"
        autoComplete="off"
        maxLength={100}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !buscado) return;
          e.preventDefault(); // Enter elige; no envía el formulario.
          const una = exacta ?? (coincidencias.length === 1 ? coincidencias[0] : undefined);
          if (una) setElegida(una);
        }}
      />
      {buscado && (
        <ul aria-label={`Resultados de ${etiqueta}`} className="divide-y overflow-hidden rounded-md border bg-card text-sm">
          {coincidencias.slice(0, A_LA_VISTA).map((c) => (
            <li key={c.id}>
              <button type="button" className="w-full px-3 py-2 text-left break-words hover:bg-accent" onClick={() => setElegida(c)}>
                {c.nombre}
                {c.alias && <span className="text-muted-foreground"> ({c.alias})</span>}
                {!c.activa && <span className="text-muted-foreground"> · inactiva</span>}
              </button>
            </li>
          ))}
          {coincidencias.length > A_LA_VISTA && <li className="px-3 py-2 text-muted-foreground">Hay {coincidencias.length - A_LA_VISTA} más. Escribe más letras.</li>}
          {!exacta && (
            <li>
              <button type="button" className="w-full px-3 py-2 text-left font-medium break-words text-primary hover:bg-accent" onClick={() => setElegida({ nombre: texto.trim(), activa: true })}>
                Agregar “{texto.trim()}” como nueva
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
