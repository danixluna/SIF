"use client";

import { useState } from "react";
import { Campo } from "@/components/campo";
import { Formulario } from "@/components/formulario";
import { Seleccion } from "@/components/seleccion";
import { aEntero, esCero, formatearMonto, leerMonto, restarMontos, type Moneda } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import type { Tipo } from "@/modules/transacciones/catalogos";
import { MODOS, repartirDevolucion, type Modo, type Parte } from "@/modules/transacciones/devolucion";
import { deshacer } from "../../acciones";

const CASOS: Partial<Record<Tipo | "Cobro", string>> = {
  Gasto: "Me devolvieron el dinero",
  Ingreso: "Se canceló o lo regresé",
  Cobro: "Le regresé el dinero",
};

interface Propiedades {
  id: string;
  clase: Tipo | "Cobro";
  origen: string | null;
  destino: string | null;
  moneda: Moneda;
  monedaDestino: Moneda | null;
  queda: string;
  quedaDestino: string | null;
  partes: Parte[];
  fecha: string;
  hoy: string;
}

/** Cómo queda cada parte, o por qué no se puede. null mientras el monto no sea válido o si se deshace todo. */
function vistaPrevia(partes: Parte[], monto: string, queda: string, modo: Modo, manual: Record<string, string>): { bajas?: Record<string, string>; error?: string } | null {
  try {
    const leido = leerMonto(monto, "el monto");
    if (partes.length < 2 || esCero(leido) || aEntero(leido) >= aEntero(queda)) return null;
    try {
      return { bajas: repartirDevolucion(partes, leido, modo, manual) };
    } catch (e) {
      if (e instanceof ErrorSif) return { error: e.message };
      throw e;
    }
  } catch (e) {
    if (e instanceof ErrorSif) return null;
    throw e;
  }
}

export function FormularioDeshacer({ id, clase, origen, destino, moneda, monedaDestino, queda, quedaDestino, partes, fecha, hoy }: Propiedades) {
  const [monto, setMonto] = useState(queda);
  const [modo, setModo] = useState<Modo>("Proporcional");
  const [manual, setManual] = useState<Record<string, string>>({});
  const caso = CASOS[clase];
  const previa = vistaPrevia(partes, monto, queda, modo, manual);
  const modos = (Object.entries(MODOS) as [Modo, string][]).filter(([m]) => m !== "PrimeroTerceros" || partes.some((p) => p.quien === "tercero"));
  const efecto = origen && destino ? `El dinero sale de ${destino} y vuelve a ${origen}.` : origen ? `El dinero vuelve a ${origen}.` : `El dinero sale de ${destino}.`;
  return (
    <Formulario accion={deshacer.bind(null, id)} boton={clase === "Ajuste" ? "Deshacer ajuste" : "Deshacer"}>
      {caso ? (
        <Seleccion id="caso" etiqueta="Qué pasó" opciones={[["devuelto", caso], ["error", "Lo registré por error"]]} />
      ) : (
        <input type="hidden" name="caso" value="error" />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo id="monto" etiqueta={`${quedaDestino ? "Cuánto regresó" : "Cuánto"} (${moneda})`} ayuda={`Hasta ${formatearMonto(queda, moneda)}.`} inputMode="decimal" autoComplete="off" value={monto} onChange={(e) => setMonto(e.target.value)} required />
        {quedaDestino && monedaDestino && (
          <Campo id="monto_destino" etiqueta={`Cuánto salió de ${destino} (${monedaDestino})`} ayuda={`Hasta ${formatearMonto(quedaDestino, monedaDestino)}.`} inputMode="decimal" autoComplete="off" defaultValue={quedaDestino} required />
        )}
        <Campo id="fecha" etiqueta="Cuándo" type="date" defaultValue={hoy} min={fecha} max={hoy} required />
      </div>
      <p className="text-sm text-muted-foreground">{efecto}</p>
      {previa && (
        <fieldset className="grid gap-3 rounded-lg border p-4">
          <legend className="px-1 text-sm font-medium">A quién le baja</legend>
          <Seleccion id="modo" etiqueta="Cómo se reparte" opciones={modos} value={modo} onChange={(e) => setModo(e.target.value as Modo)} />
          {modo === "Manual" && (
            <div className="grid gap-4 sm:grid-cols-2">
              {partes.map((p) => (
                <Campo key={p.id} id={`parte_${p.id}`} etiqueta={`Le baja a ${p.nombre} (${moneda})`} inputMode="decimal" autoComplete="off" value={manual[p.id] ?? ""} onChange={(e) => setManual({ ...manual, [p.id]: e.target.value })} />
              ))}
            </div>
          )}
          {previa.bajas ? (
            <ul aria-label="Cómo queda" className="grid gap-1 text-sm">
              {partes.map((p) => (
                <li key={p.id} className="flex flex-wrap justify-between gap-x-3">
                  <span className="min-w-0 break-words">{p.quien === "tercero" ? `${p.nombre} te debía` : `A ${p.nombre} le tocaban`}</span>
                  <span className="tabular-nums">
                    {formatearMonto(p.monto, moneda)}; ahora {formatearMonto(restarMontos(p.monto, [previa.bajas![p.id]!]), moneda)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" className="text-sm text-muted-foreground">
              {previa.error}
            </p>
          )}
        </fieldset>
      )}
      <Campo id="notas" etiqueta="Notas (opcional)" maxLength={1000} />
    </Formulario>
  );
}
