"use client";

import { useState } from "react";
import { Seleccion } from "@/components/seleccion";
import { metaPropuesta, metasPosibles, SENTIDOS, type OpcionMeta } from "@/modules/metas/catalogos";
import { conceptosPosibles, soloMes, type OpcionConcepto } from "@/modules/presupuesto/catalogos";

/** EP-8 HU-09: la meta a la que suma o de la que resta. Propone la que se junta en esa cuenta. Envía `meta` y `sentido_meta`. */
export function SelectorMeta({
  metas,
  tipo,
  sale,
  llega,
  inicial,
  sentidoInicial,
}: {
  metas: OpcionMeta[];
  tipo: string;
  sale: string;
  llega: string;
  /** La que ya tiene; "" si no tiene ninguna, y sin él se propone. */
  inicial?: string;
  sentidoInicial?: string | null;
}) {
  const [elegida, setElegida] = useState<string | null>(inicial ?? null);
  const posibles = metasPosibles(metas, sale, llega);
  if ((tipo !== "Ingreso" && tipo !== "Transferencia") || posibles.length === 0) return null;
  const propuesta = metaPropuesta(metas, sale, llega);
  const valor = elegida !== null && (elegida === "" || posibles.some((m) => m.id === elegida)) ? elegida : propuesta;
  const meta = posibles.find((m) => m.id === valor);
  return (
    <>
      <Seleccion
        id="meta"
        etiqueta="Es para una meta (opcional)"
        ayuda={meta?.destinoId ? (meta.destinoId === llega ? "Suma a lo que llevas." : "Resta de lo que llevas.") : undefined}
        opciones={posibles.map((m) => [m.id, m.nombre])}
        vacia="No"
        value={valor}
        onChange={(e) => setElegida(e.target.value)}
      />
      {meta && !meta.destinoId && tipo === "Transferencia" && <Seleccion id="sentido_meta" etiqueta="En esa meta" opciones={Object.entries(SENTIDOS)} defaultValue={sentidoInicial ?? "Aportacion"} />}
    </>
  );
}

/** EP-10 HU-06: el renglón del presupuesto en el que cuenta. Sin elegirlo, lo decide su categoría (W-6). Envía `concepto`. */
export function SelectorConcepto({ conceptos, tipo, fecha, actual }: { conceptos: OpcionConcepto[]; tipo: string; fecha: string; actual?: { id: string; nombre: string; periodo: string } }) {
  const posibles = conceptosPosibles(conceptos, tipo, fecha);
  const lista = actual && !posibles.some((c) => c.id === actual.id) ? [{ ...actual, nombre: `${actual.nombre} (${soloMes(actual.periodo)})` }, ...posibles] : posibles;
  if (lista.length === 0) return null;
  return (
    <Seleccion
      id="concepto"
      etiqueta="Renglón del presupuesto"
      opciones={lista.map((c) => [c.id, c.nombre])}
      vacia={tipo === "Transferencia" ? "El que le toca, según a dónde llega" : "El que le toca, según su categoría"}
      defaultValue={actual?.id ?? ""}
    />
  );
}
