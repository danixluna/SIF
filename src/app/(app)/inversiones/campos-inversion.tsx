import { Campo } from "@/components/campo";
import { Seleccion } from "@/components/seleccion";
import { CampoInstitucion } from "../cuentas/campo-institucion";

type Opciones = [string, string][];

/** Lo que también se puede cambiar después (EP-3 HU-08). */
export function CamposInversion({
  instituciones,
  tiposInstitucion,
  liquidez,
  riesgos,
  inicial,
}: {
  instituciones: Opciones;
  tiposInstitucion: Opciones;
  liquidez: Opciones;
  riesgos: Opciones;
  inicial?: { nombre: string; institucionFinancieraId: string | null; liquidez: string | null; nivelRiesgo: string | null };
}) {
  return (
    <>
      <Campo id="nombre" etiqueta="Nombre" ayuda="Como la reconocen en casa, por ejemplo “CETES a 28 días”." defaultValue={inicial?.nombre} maxLength={60} required />
      <CampoInstitucion instituciones={instituciones} tipos={tiposInstitucion} inicial={inicial?.institucionFinancieraId ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Seleccion id="liquidez" etiqueta="Cuándo puedes sacar el dinero (opcional)" opciones={liquidez} vacia="Sin indicar" defaultValue={inicial?.liquidez ?? ""} />
        <Seleccion id="riesgo" etiqueta="Riesgo (opcional)" opciones={riesgos} vacia="Sin indicar" defaultValue={inicial?.nivelRiesgo ?? ""} />
      </div>
    </>
  );
}
