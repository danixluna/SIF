import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { TIPOS_CUENTA } from "@/modules/productos/cuentas";
import { datosParaCuenta } from "../datos";
import { FormularioCuenta } from "./formulario-cuenta";

export const metadata = { title: "Nueva cuenta" };

/** EP-3 HU-01 y HU-10. */
export default async function PaginaCuentaNueva() {
  const datos = await conPerfil((db, p) => datosParaCuenta(db, p.id));
  return (
    <>
      <h1 className="text-2xl font-semibold">Nueva cuenta</h1>
      <FormularioCuenta tipos={Object.entries(TIPOS_CUENTA)} hoy={hoy()} {...datos} />
    </>
  );
}
