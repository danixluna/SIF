import { Enlace } from "@/components/enlace";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { LIQUIDEZ, RIESGOS, TIPOS_INVERSION } from "@/modules/productos/inversiones";
import { opcionesProducto } from "@/modules/transacciones/consultas";
import { datosParaCuenta } from "../../cuentas/datos";
import { FormularioInversion } from "./formulario-inversion";

export const metadata = { title: "Nueva inversión" };

/** EP-3 HU-08. */
export default async function PaginaInversionNueva() {
  const { opciones, cuentas } = await conPerfil(async (db, p) => ({
    opciones: await datosParaCuenta(db, p.id),
    cuentas: (await opcionesProducto(db, p.id)).filter((c) => c.activo && (c.tipo === "Cuenta" || c.tipo === "Apartado")).map(({ id, nombre, moneda }) => ({ id, nombre, moneda })),
  }));
  return (
    <>
      <div className="grid gap-1">
        <Enlace href="/cuentas">Cuentas</Enlace>
        <h1 className="text-2xl font-semibold">Nueva inversión</h1>
      </div>
      <FormularioInversion tipos={Object.entries(TIPOS_INVERSION)} liquidez={Object.entries(LIQUIDEZ)} riesgos={Object.entries(RIESGOS)} cuentas={cuentas} hoy={hoy()} {...opciones} />
    </>
  );
}
