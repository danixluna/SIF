"use client";

import { useState } from "react";
import { Campo } from "@/components/campo";
import { Casilla } from "@/components/casilla";
import { Formulario } from "@/components/formulario";
import { Seleccion } from "@/components/seleccion";
import type { Accion } from "@/lib/formularios";
import { ESTRATEGIAS, FUENTES, PRIORIDADES } from "@/modules/metas/catalogos";
import { PERIODICIDADES } from "@/modules/servicios/catalogos";
import { COMPARTIDO } from "@/modules/transacciones/catalogos";
import type { OpcionesMovimiento } from "@/modules/transacciones/consultas";

export interface MetaInicial {
  nombre: string;
  descripcion: string;
  deQuien: string;
  objetivo: string;
  fechaObjetivo: string;
  prioridad: string;
  fuente: string;
  destino: string;
  estrategia: string;
  aportacion: string;
  periodicidad: string;
  inicio: string;
  fin: string;
  origen: string;
  sugerido: string;
}

/** EP-8 HU-01 a HU-04. */
export function FormularioMeta({ accion, inicial, datos, hoy }: { accion: Accion; inicial?: MetaInicial; datos: Pick<OpcionesMovimiento, "productos" | "miembros">; hoy: string }) {
  const { miembros } = datos;
  const productos = datos.productos.filter((p) => p.tipo !== "Deuda");
  const [destino, setDestino] = useState(inicial?.destino ?? "");
  const [estrategia, setEstrategia] = useState(inicial?.estrategia ?? "Libre");
  const moneda = productos.find((p) => p.id === destino)?.moneda ?? "MXN";
  const programada = estrategia === "Programada";
  const lista = (ps: typeof productos) => ps.map((p): [string, string] => [p.id, p.moneda === "USD" ? `${p.nombre} (USD)` : p.nombre]);
  return (
    <Formulario accion={accion} boton={inicial ? "Guardar cambios" : "Crear meta"}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo id="nombre" etiqueta="Para qué es" ayuda="Por ejemplo, “Viaje a Oaxaca”." defaultValue={inicial?.nombre} maxLength={60} required />
        <Campo id="objetivo" etiqueta={`Cuánto quieres juntar (${moneda})`} inputMode="decimal" autoComplete="off" defaultValue={inicial?.objetivo} required />
        <Seleccion
          id="destino"
          etiqueta="Dónde se junta (opcional)"
          ayuda={destino ? "Lo que entre suma y lo que salga resta, si dices que es para esta meta." : "Una cuenta, un apartado o una inversión. Sin ella, en cada movimiento dices si suma o resta."}
          opciones={lista(productos)}
          vacia="En ninguna en especial"
          value={destino}
          onChange={(e) => setDestino(e.target.value)}
        />
        <Campo id="fecha_objetivo" etiqueta="Para cuándo (opcional)" type="date" defaultValue={inicial?.fechaObjetivo} />
        {miembros.length > 1 ? (
          <Seleccion id="de_quien" etiqueta="De quién es" opciones={[[COMPARTIDO, "Del hogar"], ...miembros.map((m): [string, string] => [m.id, m.nombre])]} vacia={inicial && !inicial.deQuien ? "Elige una opción" : undefined} defaultValue={inicial?.deQuien ?? COMPARTIDO} required />
        ) : (
          <input type="hidden" name="de_quien" value={miembros[0]?.id ?? ""} />
        )}
        <Seleccion id="prioridad" etiqueta="Prioridad" opciones={Object.entries(PRIORIDADES)} defaultValue={inicial?.prioridad ?? "Media"} />
        <Seleccion id="estrategia" etiqueta="Cómo vas a ahorrar" ayuda={programada ? "Entra sola al presupuesto de cada mes." : undefined} opciones={Object.entries(ESTRATEGIAS)} value={estrategia} onChange={(e) => setEstrategia(e.target.value)} />
        {programada ? (
          <>
            <Campo id="aportacion" etiqueta={`Cuánto cada vez (${moneda})`} inputMode="decimal" autoComplete="off" defaultValue={inicial?.aportacion} required />
            <Seleccion id="periodicidad" etiqueta="Cada cuándo" opciones={Object.entries(PERIODICIDADES)} defaultValue={inicial?.periodicidad || "Mensual"} />
            <Campo id="inicio" etiqueta="Primera aportación" ayuda="Las demás se cuentan desde ahí." type="date" defaultValue={inicial?.inicio || hoy} required />
            <Campo id="fin" etiqueta="Última aportación (opcional)" type="date" defaultValue={inicial?.fin} />
            <Seleccion id="origen" etiqueta="De dónde sale (opcional)" ayuda="Hace falta para anotarlas en Movimientos." opciones={lista(productos.filter((p) => p.id !== destino))} vacia="Aún no sé" defaultValue={inicial?.origen ?? ""} />
          </>
        ) : (
          <Campo id="sugerido" etiqueta={`Cuánto te gustaría aportar cada vez (${moneda}, opcional)`} ayuda="Solo es una referencia." inputMode="decimal" autoComplete="off" defaultValue={inicial?.sugerido} />
        )}
      </div>
      <details className="group">
        <summary className="w-fit cursor-pointer text-sm text-primary underline-offset-4 hover:underline">Más opciones</summary>
        <div className="grid gap-4 pt-4 sm:grid-cols-2">
          <Seleccion id="fuente" etiqueta="Con qué dinero" opciones={Object.entries(FUENTES)} defaultValue={inicial?.fuente ?? "Cualquiera"} />
          <Campo id="descripcion" etiqueta="Descripción" maxLength={500} defaultValue={inicial?.descripcion} />
          {!inicial && <Casilla name="despues">Todavía no empieza: la activo después</Casilla>}
        </div>
      </details>
    </Formulario>
  );
}
