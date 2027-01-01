"use client";

import { useState } from "react";
import { Formulario } from "@/components/formulario";
import { Seleccion } from "@/components/seleccion";
import { registrar } from "./acciones";
import { CamposTarjeta } from "./campos-tarjeta";

type Opciones = [string, string][];

/** HU-12: débito carga a una cuenta; crédito y adicional, a la deuda de una tarjeta de crédito. */
export function NuevaTarjeta({
  tipos,
  modalidades,
  miembros,
  productos,
  cuentaInicial,
}: {
  tipos: Opciones;
  modalidades: Opciones;
  miembros: Opciones;
  productos: { id: string; nombre: string; credito: boolean }[];
  cuentaInicial?: string;
}) {
  const disponibles = tipos.filter(([t]) => productos.some((p) => p.credito === (t !== "Debito")));
  const [tipo, setTipo] = useState(disponibles[0]?.[0] ?? "Debito");
  return (
    <Formulario accion={registrar} boton="Registrar tarjeta" limpiar alGuardar={() => setTipo(disponibles[0]![0])}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Seleccion id="tipo" etiqueta="Tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} opciones={disponibles} />
        <Seleccion
          key={tipo}
          id="producto"
          etiqueta="Carga a"
          opciones={productos.filter((p) => p.credito === (tipo !== "Debito")).map((p) => [p.id, p.nombre])}
          defaultValue={cuentaInicial}
        />
        <Seleccion id="modalidad" etiqueta="Modalidad" opciones={modalidades} />
        <CamposTarjeta miembros={miembros} />
      </div>
      <p className="text-xs text-muted-foreground">
        SIF nunca pide el número completo, el vencimiento ni el código de seguridad.
        {!productos.some((p) => p.credito) && " Las tarjetas de crédito se podrán registrar cuando SIF lleve deudas."}
      </p>
    </Formulario>
  );
}
