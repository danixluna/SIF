import { Campo } from "@/components/campo";
import { Seleccion } from "@/components/seleccion";

/** Lo que también se puede cambiar después (HU-13). `prefijo` distingue los campos de cada renglón. */
export function CamposTarjeta({
  miembros,
  tarjeta,
  prefijo = "",
}: {
  miembros: [string, string][];
  tarjeta?: { miembroId: string; terminacion: string; alias: string | null };
  prefijo?: string;
}) {
  return (
    <>
      <Seleccion id={`${prefijo}miembro`} name="miembro" etiqueta="Quién la usa" opciones={miembros} defaultValue={tarjeta?.miembroId} />
      <Campo
        id={`${prefijo}terminacion`}
        name="terminacion"
        etiqueta="Últimos 4 dígitos"
        inputMode="numeric"
        autoComplete="off"
        pattern="\d{4}"
        title="Solo 4 números"
        maxLength={4}
        defaultValue={tarjeta?.terminacion}
        required
      />
      <Campo id={`${prefijo}alias`} name="alias" etiqueta="Alias (opcional)" maxLength={60} defaultValue={tarjeta?.alias ?? ""} />
    </>
  );
}
