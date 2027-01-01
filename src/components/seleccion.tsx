import type { ComponentProps } from "react";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Campo } from "./campo";

/** Lista de opciones con su etiqueta. `vacia` agrega una primera opción sin valor. */
export function Seleccion({
  id,
  etiqueta,
  ayuda,
  opciones,
  vacia,
  ...select
}: { id: string; etiqueta: string; ayuda?: string; opciones: [valor: string, nombre: string][]; vacia?: string } & Omit<ComponentProps<typeof NativeSelect>, "id" | "children">) {
  return (
    <Campo id={id} etiqueta={etiqueta} ayuda={ayuda}>
      <NativeSelect id={id} name={id} className="w-full" aria-describedby={ayuda ? `${id}-ayuda` : undefined} {...select}>
        {vacia !== undefined && <NativeSelectOption value="">{vacia}</NativeSelectOption>}
        {opciones.map(([valor, nombre]) => (
          <NativeSelectOption key={valor} value={valor}>
            {nombre}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </Campo>
  );
}
