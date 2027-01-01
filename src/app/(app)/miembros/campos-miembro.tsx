import { Campo } from "@/components/campo";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { Miembro, Rol } from "@/modules/perfil-miembros/miembros";

export function CamposMiembro({ miembro, roles, ayudaRol }: { miembro?: Miembro; roles: Rol[]; ayudaRol?: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Campo id="nombre" etiqueta="Nombre" defaultValue={miembro?.nombre} maxLength={100} required />
      <Campo id="rol" etiqueta="Rol" ayuda={ayudaRol}>
        <NativeSelect id="rol" name="rol" defaultValue={miembro?.rol ?? roles[0]} className="w-full">
          {roles.map((r) => (
            <NativeSelectOption key={r}>{r}</NativeSelectOption>
          ))}
        </NativeSelect>
      </Campo>
      <Campo id="rfc" etiqueta="RFC (opcional)" defaultValue={miembro?.rfc ?? ""} maxLength={13} autoCapitalize="characters" />
      <Campo id="regimen_fiscal" etiqueta="Régimen fiscal (opcional)" defaultValue={miembro?.regimenFiscal ?? ""} maxLength={100} />
      <Campo id="ocupacion" etiqueta="Ocupación (opcional)" defaultValue={miembro?.ocupacion ?? ""} maxLength={100} />
    </div>
  );
}
