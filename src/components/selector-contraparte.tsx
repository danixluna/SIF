"use client";

import { useState } from "react";
import { Campo } from "@/components/campo";
import { Seleccion } from "@/components/seleccion";
import { Button } from "@/components/ui/button";
import { normalizar } from "@/lib/texto";
import type { OpcionContraparte } from "@/modules/contrapartes/contrapartes";

const A_LA_VISTA = 6;

/** Los nombres que aún no existen en cada selector del mismo formulario, por prefijo. El tipo falta si solo se escribió el nombre. */
export type Nuevas = Record<string, { nombre: string; tipo?: string }>;

/**
 * EP-2 HU-06: buscar una contraparte o escribir una nueva. Envía `<prefijo>_id`, o `<prefijo>_nombre` y `<prefijo>_tipo`
 * (leerContraparte); la nueva se crea al guardar lo demás. Agregarla con su tipo es opcional: basta con el nombre.
 * Con `nuevas` compartido, lo que se escribió en un selector se ofrece en los demás sin volver a capturarlo.
 */
export function SelectorContraparte({
  prefijo,
  etiqueta,
  ayuda,
  contrapartes,
  tipos,
  inicial,
  nuevas,
  setNuevas,
}: {
  prefijo: string;
  etiqueta: string;
  ayuda?: string;
  contrapartes: OpcionContraparte[];
  tipos: [string, string][];
  /** Id de la que ya estaba elegida. */
  inicial?: string | null;
  nuevas: Nuevas;
  setNuevas: (cambio: (antes: Nuevas) => Nuevas) => void;
}) {
  const [texto, setTexto] = useState("");
  const [elegida, setElegida] = useState<{ id?: string; nombre: string; activa: boolean; /** Se escribió en otro selector, que tiene su tipo. */ deOtro?: boolean } | null>(contrapartes.find((c) => c.id === inicial) ?? null);
  const buscado = normalizar(texto);
  const coincidencias = buscado ? contrapartes.filter((c) => normalizar(c.nombre).includes(buscado) || (c.alias && normalizar(c.alias).includes(buscado))) : [];
  const exacta = coincidencias.find((c) => normalizar(c.nombre) === buscado);

  const anotar = (nueva: Nuevas[string] | null) => setNuevas(({ [prefijo]: _, ...resto }) => (nueva?.nombre.trim() ? { ...resto, [prefijo]: nueva } : resto));
  const deOtros = Object.entries(nuevas)
    .filter(([p]) => p !== prefijo)
    .map(([, n]) => n);
  const tipoDe = (nombre: string) => deOtros.find((n) => n.tipo && normalizar(n.nombre) === normalizar(nombre))?.tipo ?? "";
  const sugeridas = deOtros
    .filter((n, i) => {
      const suyo = normalizar(n.nombre);
      return suyo.includes(buscado) && !contrapartes.some((c) => normalizar(c.nombre) === suyo) && deOtros.findIndex((o) => normalizar(o.nombre) === suyo) === i;
    })
    .map((n) => n.nombre.trim());
  const elegir = (c: NonNullable<typeof elegida>) => {
    setElegida(c);
    if (c.id || c.deOtro) anotar(null);
  };

  if (elegida)
    return (
      <div role="group" aria-label={etiqueta} className="grid min-w-0 content-start gap-1.5">
        <span className="text-sm leading-none font-medium">{etiqueta}</span>
        <div className="flex min-h-9 items-center justify-between gap-3 rounded-md border bg-accent/50 py-1 pr-1 pl-3">
          <span className="min-w-0 text-sm break-words">{elegida.nombre}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setElegida(null);
              setTexto("");
              anotar(null);
            }}
          >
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
            {elegida.deOtro ? (
              <input type="hidden" name={`${prefijo}_tipo`} value={tipoDe(elegida.nombre)} />
            ) : (
              <Seleccion id={`${prefijo}_tipo`} etiqueta="Es nueva. ¿Qué es?" opciones={tipos} value={nuevas[prefijo]?.tipo ?? tipos[0]![0]} onChange={(e) => anotar({ nombre: elegida.nombre, tipo: e.target.value })} />
            )}
          </>
        )}
      </div>
    );
  return (
    <div className="grid min-w-0 content-start gap-1.5">
      <Campo
        id={`${prefijo}_nombre`}
        etiqueta={etiqueta}
        ayuda={buscado ? undefined : ayuda}
        placeholder="Busca o escribe un nombre"
        autoComplete="off"
        maxLength={100}
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          anotar({ nombre: e.target.value });
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !buscado) return;
          e.preventDefault(); // Enter elige; no envía el formulario.
          const una = exacta ?? (coincidencias.length === 1 ? coincidencias[0] : undefined);
          if (una) elegir(una);
        }}
      />
      {tipoDe(texto) && <input type="hidden" name={`${prefijo}_tipo`} value={tipoDe(texto)} />}
      {(buscado || sugeridas.length > 0) && (
        <ul aria-label={`Resultados de ${etiqueta}`} className="divide-y overflow-hidden rounded-md border bg-card text-sm">
          {sugeridas.map((nombre) => (
            <li key={nombre}>
              <button type="button" className="w-full px-3 py-2 text-left break-words hover:bg-accent" onClick={() => elegir({ nombre, activa: true, deOtro: true })}>
                {nombre}
                <span className="text-muted-foreground"> · en este movimiento</span>
              </button>
            </li>
          ))}
          {coincidencias.slice(0, A_LA_VISTA).map((c) => (
            <li key={c.id}>
              <button type="button" className="w-full px-3 py-2 text-left break-words hover:bg-accent" onClick={() => elegir(c)}>
                {c.nombre}
                {c.alias && <span className="text-muted-foreground"> ({c.alias})</span>}
                {!c.activa && <span className="text-muted-foreground"> · inactiva</span>}
              </button>
            </li>
          ))}
          {coincidencias.length > A_LA_VISTA && <li className="px-3 py-2 text-muted-foreground">Hay {coincidencias.length - A_LA_VISTA} más. Escribe más letras.</li>}
          {buscado && !exacta && !sugeridas.some((n) => normalizar(n) === buscado) && (
            <li>
              <button
                type="button"
                className="w-full px-3 py-2 text-left font-medium break-words text-primary hover:bg-accent"
                onClick={() => {
                  anotar({ nombre: texto.trim(), tipo: tipos[0]![0] });
                  elegir({ nombre: texto.trim(), activa: true });
                }}
              >
                Agregar “{texto.trim()}” como nueva
              </button>
            </li>
          )}
        </ul>
      )}
      {buscado && !exacta && <p className="text-xs text-muted-foreground">Agregarla es opcional. Si sigues, se guarda solo con ese nombre.</p>}
    </div>
  );
}
