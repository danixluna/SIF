"use client";

import { useState } from "react";
import { Campo } from "@/components/campo";
import { Formulario } from "@/components/formulario";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { guardarPerfil } from "./acciones";

/** EP-1 HU-01 y HU-04: propone a la persona y a su pareja; se puede quitar o agregar a quien haga falta (C1). */
export function FormularioPerfil({ nombreUsuario, nombrePropio }: { nombreUsuario: string; nombrePropio: string }) {
  const [otros, setOtros] = useState([{ llave: 0, rol: "Pareja" }]);
  const agregar = () => setOtros([...otros, { llave: Math.max(-1, ...otros.map((o) => o.llave)) + 1, rol: "Otro" }]);
  return (
    <Formulario accion={guardarPerfil} boton="Crear mi perfil" className="gap-8">
      <section className="grid gap-4">
        <h2 className="font-semibold">Tú</h2>
        <Campo id="nombre_propio" etiqueta="Tu nombre" ayuda="Así te va a mostrar SIF. Eres el miembro Principal del perfil." defaultValue={nombrePropio} autoComplete="given-name" maxLength={100} required />
        <Campo id="nombre_usuario" etiqueta="Nombre de usuario" ayuda="No se puede cambiar después de crear el perfil." defaultValue={nombreUsuario} autoComplete="username" maxLength={50} required />
      </section>
      <section className="grid gap-4">
        <h2 className="font-semibold">Tu perfil</h2>
        <Campo id="nombre_perfil" etiqueta="Nombre del perfil" ayuda="Por ejemplo, Casa o Nuestro hogar." maxLength={100} required />
      </section>
      <section className="grid gap-4">
        <div>
          <h2 className="font-semibold">¿De quién más vas a llevar las finanzas?</h2>
          <p className="text-sm text-muted-foreground">
            Solo tú entras a SIF. Con dos personas o más, lo compartido empieza repartido en partes iguales y lo puedes cambiar después.
          </p>
        </div>
        {otros.map((o) => (
          <div key={o.llave} className="grid grid-cols-[1fr_auto] items-end gap-3 rounded-lg border bg-card p-4 sm:grid-cols-[1fr_9rem_auto]">
            <div className="col-span-2 sm:col-span-1">
              <Campo id={`otro_nombre_${o.llave}`} name="otro_nombre" etiqueta="Nombre" maxLength={100} required />
            </div>
            <Campo id={`otro_rol_${o.llave}`} etiqueta="Rol">
              <NativeSelect id={`otro_rol_${o.llave}`} name="otro_rol" defaultValue={o.rol} className="w-full">
                <NativeSelectOption value="Pareja">Pareja</NativeSelectOption>
                <NativeSelectOption value="Otro">Otro</NativeSelectOption>
              </NativeSelect>
            </Campo>
            <Button type="button" variant="ghost" onClick={() => setOtros(otros.filter((x) => x !== o))}>
              Quitar
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" className="justify-self-start" onClick={agregar}>
          Agregar persona
        </Button>
      </section>
    </Formulario>
  );
}
