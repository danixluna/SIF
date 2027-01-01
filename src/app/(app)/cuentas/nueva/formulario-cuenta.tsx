"use client";

import { useState, type ComponentProps } from "react";
import { Campo } from "@/components/campo";
import { Formulario } from "@/components/formulario";
import { Seleccion } from "@/components/seleccion";
import { crear } from "../acciones";
import { CampoInstitucion } from "../campo-institucion";
import { CamposTitulares } from "../campos-titulares";

type Opciones = [string, string][];

export function FormularioCuenta({
  tipos,
  instituciones,
  tiposInstitucion,
  hoy,
  ...titulares
}: { tipos: Opciones; instituciones: Opciones; tiposInstitucion: Opciones; hoy: string } & ComponentProps<typeof CamposTitulares>) {
  const [tipo, setTipo] = useState(tipos[0]![0]);
  return (
    <Formulario accion={crear} boton="Crear cuenta">
      <Campo id="nombre" etiqueta="Nombre" ayuda="Como la reconocen en casa, por ejemplo “BBVA nómina”." maxLength={60} required />
      <Seleccion
        id="tipo"
        etiqueta="Tipo"
        value={tipo}
        onChange={(e) => setTipo(e.target.value)}
        opciones={tipos}
        ayuda={tipo === "Efectivo" ? "Conviene una cuenta de efectivo por persona." : undefined}
      />
      {tipo !== "Efectivo" && <CampoInstitucion instituciones={instituciones} tipos={tiposInstitucion} />}
      <CamposTitulares {...titulares} />
      <Seleccion id="moneda" etiqueta="Moneda" ayuda="No se puede cambiar después." opciones={[["MXN", "Pesos (MXN)"], ["USD", "Dólares (USD)"]]} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo id="saldo" etiqueta="Saldo inicial" inputMode="decimal" autoComplete="off" placeholder="0.00" ayuda="Todo lo que tiene la cuenta, con lo que esté en apartados. Si está sobregirada, ponlo en negativo." />
        <Campo id="fecha" etiqueta="Saldo al día" type="date" defaultValue={hoy} max={hoy} required />
      </div>
    </Formulario>
  );
}
