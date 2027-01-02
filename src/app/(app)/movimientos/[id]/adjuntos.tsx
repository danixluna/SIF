"use client";

import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { Adjunto } from "@/modules/adjuntos/adjuntos";
import { MAXIMO_BYTES, TIPOS_ARCHIVO } from "@/modules/adjuntos/catalogos";
import { prepararSubida, quitarArchivo, terminarSubida } from "../acciones";

const peso = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
/** Algunos navegadores no dicen el tipo de un HEIC. */
const tipoDe = (a: File) => a.type || ({ heic: "image/heic", heif: "image/heif", pdf: "application/pdf" }[a.name.split(".").at(-1)?.toLowerCase() ?? ""] ?? "");

/** EP-10 HU-13: el archivo va directo del navegador al almacén (ADR 0003). */
export function Adjuntos({ id, archivos }: { id: string; archivos: Adjunto[] }) {
  const campo = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  const [ocupado, hacer] = useTransition();

  const subir = (elegidos: File[]) =>
    hacer(async () => {
      setError(undefined);
      for (const a of elegidos) {
        const tipo = tipoDe(a);
        // Antes de mandarlo; el servidor y el almacén lo vuelven a revisar.
        if (a.size > MAXIMO_BYTES) return setError(`${a.name} pesa más de 10 MB. Usa una versión más ligera.`);
        const permiso = await prepararSubida(id, { nombre: a.name, tipo, bytes: a.size });
        if (!permiso.url || !permiso.ruta) return setError(permiso.error);
        const subida = await fetch(permiso.url, { method: "PUT", headers: { "content-type": tipo, "x-upsert": "false" }, body: a }).catch(() => null);
        if (!subida?.ok) return setError(`No se pudo subir ${a.name}. Revisa tu conexión e inténtalo otra vez.`);
        const r = await terminarSubida(id, permiso.ruta, a.name);
        if (r.error) return setError(r.error);
      }
    });

  return (
    <>
      {archivos.length > 0 && (
        <ul aria-label="Archivos" className="divide-y">
          {archivos.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <a href={`/movimientos/${id}/archivo/${a.id}`} target="_blank" rel="noreferrer" className="min-w-0 break-words text-primary underline-offset-4 hover:underline">
                {a.nombre}
              </a>
              <span className="text-sm text-muted-foreground">
                {TIPOS_ARCHIVO[a.tipo as keyof typeof TIPOS_ARCHIVO] ?? "Archivo"}, {peso(a.bytes)}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="ml-auto"
                disabled={ocupado}
                aria-label={`Quitar ${a.nombre}`}
                onClick={() =>
                  hacer(async () => {
                    setError((await quitarArchivo(id, a.id)).error);
                  })
                }
              >
                Quitar
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid justify-items-start gap-1.5">
        <input
          ref={campo}
          type="file"
          multiple
          hidden
          aria-label="Archivos para adjuntar"
          accept={`${Object.keys(TIPOS_ARCHIVO).join(",")},.heic,.heif`}
          onChange={(e) => {
            const elegidos = [...(e.target.files ?? [])];
            e.target.value = "";
            if (elegidos.length > 0) subir(elegidos);
          }}
        />
        <Button type="button" variant="outline" size="sm" disabled={ocupado} onClick={() => campo.current?.click()}>
          {ocupado ? "Un momento…" : "Adjuntar archivo"}
        </Button>
        <p role="status" className={error ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>
          {error ?? "Fotos o PDF de hasta 10 MB. Solo tú puedes verlos."}
        </p>
      </div>
    </>
  );
}
