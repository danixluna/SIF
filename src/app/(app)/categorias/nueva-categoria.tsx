"use client";

import { useState } from "react";
import { Campo } from "@/components/campo";
import { Formulario } from "@/components/formulario";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { crear } from "./acciones";

const TIPOS = [
  { campo: "ingreso", nombre: "Ingreso" },
  { campo: "gasto", nombre: "Gasto" },
  { campo: "transferencia", nombre: "Transferencia" },
] as const;
type Aplica = Record<(typeof TIPOS)[number]["campo"], boolean>;
const SOLO_GASTO: Aplica = { ingreso: false, gasto: true, transferencia: false };

/** EP-1 HU-09: una subcategoría empieza con el "aplica a" de su padre y solo se puede restringir. */
export function NuevaCategoria({ padres }: { padres: { id: string; nombre: string; aplica: Aplica }[] }) {
  const [nombre, setNombre] = useState("");
  const [padreId, setPadreId] = useState("");
  const [aplica, setAplica] = useState(SOLO_GASTO);
  const padre = padres.find((p) => p.id === padreId);
  return (
    <Formulario accion={crear} boton="Crear categoría" alGuardar={() => setNombre("")}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo id="nombre" etiqueta="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} required />
        <Campo id="padre" etiqueta="Dentro de">
          <NativeSelect
            id="padre"
            name="padre"
            className="w-full"
            value={padreId}
            onChange={(e) => {
              setPadreId(e.target.value);
              setAplica(padres.find((p) => p.id === e.target.value)?.aplica ?? SOLO_GASTO);
            }}
          >
            <NativeSelectOption value="">Ninguna (categoría principal)</NativeSelectOption>
            {padres.map((p) => (
              <NativeSelectOption key={p.id} value={p.id}>
                {p.nombre}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Campo>
      </div>
      <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
        <legend className="mb-1.5 text-sm font-medium">Aplica a</legend>
        {TIPOS.map((t) => (
          <label key={t.campo} className="flex items-center gap-2 text-sm has-disabled:opacity-50">
            <input
              type="checkbox"
              name={t.campo}
              className="size-4 accent-primary"
              checked={aplica[t.campo]}
              disabled={padre && !padre.aplica[t.campo]}
              onChange={(e) => setAplica({ ...aplica, [t.campo]: e.target.checked })}
            />
            {t.nombre}
          </label>
        ))}
      </fieldset>
    </Formulario>
  );
}
