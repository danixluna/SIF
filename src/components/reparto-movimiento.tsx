"use client";

import { useState } from "react";
import { CamposReparto, type IntegranteReparto } from "@/components/campos-reparto";
import { Campo } from "@/components/campo";
import { Seleccion } from "@/components/seleccion";
import { Button } from "@/components/ui/button";
import { esCero, esNegativo, formatearMonto, montoONada, restarMontos, sinSigno, type Moneda } from "@/lib/dinero";
import { aCentesimas, repartir } from "@/modules/reparto/porcentajes";

export interface RepartoInicial {
  criterio: string;
  valores: Record<string, string>;
}

/**
 * EP-12 HU-02: cómo se reparte este movimiento. Mientras no se abra, usa el predeterminado y no envía nada; abierto,
 * envía `reparto` (porcentaje o monto) y `pct_<miembro>` o `parte_<miembro>`.
 */
export function RepartoMovimiento({
  integrantes,
  predeterminado,
  inicial,
  hogar,
  titulares,
  moneda,
}: {
  integrantes: IntegranteReparto[];
  predeterminado: { miembroId: string; nombre: string; porcentaje: string }[] | null;
  inicial?: RepartoInicial | null;
  /** Lo que se reparte: el monto sin lo que deben terceros. null mientras no se pueda calcular. */
  hogar: string | null;
  /** Ids de quienes pagaron o recibieron: a ellos va el resto del redondeo (S-2). */
  titulares: string[];
  moneda: Moneda;
}) {
  const [propio, setPropio] = useState(Boolean(inicial) || !predeterminado);
  const [criterio, setCriterio] = useState(inicial?.criterio ?? "porcentaje");
  const [montos, setMontos] = useState<Record<string, string>>(inicial?.criterio === "monto" ? inicial.valores : {});
  const porMiembro = predeterminado && Object.fromEntries(predeterminado.map((p) => [p.miembroId, p.porcentaje]));

  /** Cuánto le toca a cada quien con esos porcentajes, antes de guardar. */
  const cuanto = (porcentajes: Record<string, string>) => {
    const pesos = Object.entries(porcentajes).map(([id, p]) => ({ id, peso: BigInt(aCentesimas(p) ?? 0) }));
    if (!hogar || esNegativo(hogar) || pesos.reduce((s, p) => s + p.peso, 0n) !== 10_000n) return {};
    const principal = integrantes.find((i) => i.principal)?.id;
    const primero = (ids: string[]) => (principal && ids.includes(principal) ? principal : [...ids].sort()[0]);
    const conParte = pesos.filter((p) => p.peso > 0n).map((p) => p.id);
    const resto = primero(conParte.filter((id) => titulares.includes(id))) ?? primero(conParte)!;
    return Object.fromEntries(Object.entries(repartir(hogar, pesos, resto)).map(([id, m]) => [id, formatearMonto(m, moneda)]));
  };

  if (!propio && porMiembro) {
    const partes = cuanto(porMiembro);
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
        <p className="min-w-0 text-sm">Se reparte {predeterminado.map((p) => `${p.nombre} ${p.porcentaje} %${partes[p.miembroId] ? ` (${partes[p.miembroId]})` : ""}`).join(", ")}.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => setPropio(true)}>
          Cambiar solo en este
        </Button>
      </div>
    );
  }
  const leidos = integrantes.map((i) => (montos[i.id]?.trim() ? montoONada(montos[i.id]!) : "0"));
  const falta = hogar && leidos.every((m) => m !== null) ? restarMontos(hogar, leidos as string[]) : null;
  return (
    <fieldset className="grid min-w-0 gap-4 rounded-lg border p-4">
      <legend className="px-1 text-sm font-medium">Reparto solo de este movimiento</legend>
      <Seleccion
        id="reparto"
        etiqueta="Repartir por"
        opciones={[
          ["porcentaje", "Porcentaje"],
          ["monto", "Monto"],
        ]}
        value={criterio}
        onChange={(e) => setCriterio(e.target.value)}
      />
      {criterio === "porcentaje" ? (
        <CamposReparto integrantes={integrantes} inicial={(inicial?.criterio === "porcentaje" ? inicial.valores : porMiembro) ?? undefined} cuanto={cuanto} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {integrantes.map((i) => (
            <Campo
              key={i.id}
              id={`parte_${i.id}`}
              etiqueta={`A ${i.nombre} le toca (${moneda})`}
              inputMode="decimal"
              autoComplete="off"
              value={montos[i.id] ?? ""}
              onChange={(e) => setMontos({ ...montos, [i.id]: e.target.value })}
            />
          ))}
          {falta && (
            <output className={esCero(falta) ? "text-sm text-muted-foreground" : "text-sm font-medium text-destructive"}>
              {esCero(falta) ? `Suma ${formatearMonto(hogar!, moneda)}.` : `${esNegativo(falta) ? "Sobran" : "Faltan"} ${formatearMonto(sinSigno(falta), moneda)} por repartir.`}
            </output>
          )}
        </div>
      )}
      {predeterminado && (
        <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => setPropio(false)}>
          Usar el reparto de siempre
        </Button>
      )}
    </fieldset>
  );
}
