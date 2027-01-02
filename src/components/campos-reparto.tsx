"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { aCentesimas, deCentesimas, partesIguales } from "@/modules/reparto/porcentajes";

export interface IntegranteReparto {
  id: string;
  nombre: string;
  principal: boolean;
}

/** Porcentaje por miembro, con la suma a la vista. Propone partes iguales salvo que reciba valores iniciales (D7). */
export function CamposReparto({
  integrantes,
  inicial,
  cuanto,
}: {
  integrantes: IntegranteReparto[];
  inicial?: Record<string, string>;
  /** Lo que le toca a cada quien con esos porcentajes, por Id, para mostrarlo junto a su nombre. */
  cuanto?: (porcentajes: Record<string, string>) => Record<string, string>;
}) {
  const [valores, setValores] = useState(inicial ?? partesIguales(integrantes));
  const centesimas = integrantes.map((i) => aCentesimas(valores[i.id] ?? ""));
  const suma = centesimas.every((c) => c !== null) ? centesimas.reduce<number>((s, c) => s + c!, 0) : null;
  const partes = cuanto?.(valores) ?? {};
  return (
    <fieldset className="grid min-w-0 gap-3">
      <legend className="mb-1 text-sm font-medium">Porcentaje de cada quien</legend>
      {integrantes.map((i) => (
        <div key={i.id} className="flex items-center justify-between gap-3">
          <Label htmlFor={`pct_${i.id}`} className="min-w-0 break-words font-normal">
            {i.nombre}
          </Label>
          <div className="flex shrink-0 items-center gap-2">
            {partes[i.id] && <span className="text-sm text-muted-foreground tabular-nums">{partes[i.id]}</span>}
            <Input
              id={`pct_${i.id}`}
              name={`pct_${i.id}`}
              inputMode="decimal"
              autoComplete="off"
              required
              className="w-24 text-right tabular-nums"
              value={valores[i.id] ?? ""}
              onChange={(e) => setValores({ ...valores, [i.id]: e.target.value.replace(",", ".") })}
            />
            <span aria-hidden className="text-sm text-muted-foreground">
              %
            </span>
          </div>
        </div>
      ))}
      <div className="flex items-center justify-between gap-3 border-t pt-3">
        <Button type="button" variant="outline" size="sm" onClick={() => setValores(partesIguales(integrantes))}>
          Partes iguales
        </Button>
        <output className={cn("text-sm tabular-nums", suma === 10_000 ? "text-muted-foreground" : "font-medium text-destructive")}>
          {suma === null ? "Revisa los porcentajes" : suma === 10_000 ? "Suma 100 %" : `Suma ${deCentesimas(suma)} %, debe ser 100 %`}
        </output>
      </div>
    </fieldset>
  );
}
