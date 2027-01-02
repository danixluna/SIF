"use client";

import { useState, type ComponentProps } from "react";
import { Campo } from "@/components/campo";
import { Formulario } from "@/components/formulario";
import { Seleccion } from "@/components/seleccion";
import type { Moneda } from "@/lib/dinero";
import { CamposTitulares } from "../../cuentas/campos-titulares";
import { crear } from "../acciones";
import { CamposInversion } from "../campos-inversion";

/** HU-08: ya la tenía (capital, valor y fecha por separado) o la compra ahora (sale de una cuenta). */
export function FormularioInversion({
  tipos,
  cuentas,
  hoy,
  miembros,
  propuesta,
  ...campos
}: { tipos: [string, string][]; cuentas: { id: string; nombre: string; moneda: Moneda }[]; hoy: string } & ComponentProps<typeof CamposTitulares> & ComponentProps<typeof CamposInversion>) {
  const [modo, setModo] = useState("tenia");
  const [moneda, setMoneda] = useState<Moneda>("MXN");
  const [cuenta, setCuenta] = useState("");
  const sale = cuentas.find((c) => c.id === cuenta);
  return (
    <Formulario accion={crear} boton="Crear inversión">
      <Seleccion id="tipo" etiqueta="Qué es" opciones={tipos} />
      <CamposInversion {...campos} />
      <CamposTitulares miembros={miembros} propuesta={propuesta} />
      <Seleccion
        id="moneda"
        etiqueta="Moneda"
        ayuda="No se puede cambiar después. Para cripto, la moneda en que la valúas."
        value={moneda}
        onChange={(e) => setMoneda(e.target.value as Moneda)}
        opciones={[
          ["MXN", "Pesos (MXN)"],
          ["USD", "Dólares (USD)"],
        ]}
      />
      <Seleccion
        id="modo"
        etiqueta="Cómo la registras"
        value={modo}
        onChange={(e) => setModo(e.target.value)}
        opciones={[["tenia", "Ya la tenía"], ...(cuentas.length > 0 ? [["compro", "La compro con dinero de una cuenta"] as [string, string]] : [])]}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        {modo === "compro" && <Seleccion id="cuenta" etiqueta="De qué cuenta sale" opciones={cuentas.map((c) => [c.id, c.moneda === "USD" ? `${c.nombre} (USD)` : c.nombre])} vacia="Elige una" value={cuenta} onChange={(e) => setCuenta(e.target.value)} required />}
        {modo === "compro" && sale && sale.moneda !== moneda && <Campo id="salio" etiqueta={`Cuánto salió de la cuenta (${sale.moneda})`} inputMode="decimal" autoComplete="off" required />}
        <Campo id="capital" etiqueta={`${modo === "tenia" ? "Cuánto has puesto" : "Cuánto compras"} (${moneda})`} inputMode="decimal" autoComplete="off" required />
        {modo === "tenia" && <Campo id="valor" etiqueta={`Cuánto vale (${moneda})`} inputMode="decimal" autoComplete="off" required />}
        <Campo id="fecha" etiqueta={modo === "tenia" ? "Valor al día" : "Cuándo"} type="date" defaultValue={hoy} max={hoy} required />
      </div>
      {modo === "tenia" && <p className="text-sm text-muted-foreground">Revisa bien cuánto has puesto: después solo cambia con compras y retiros.</p>}
    </Formulario>
  );
}
