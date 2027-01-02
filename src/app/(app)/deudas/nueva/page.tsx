import { Enlace } from "@/components/enlace";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { crear } from "../acciones";
import { datosParaDeuda } from "../datos";
import { FormularioDeuda } from "../formulario-deuda";

export const metadata = { title: "Nueva deuda" };

/** EP-4 HU-01. */
export default async function PaginaDeudaNueva() {
  const datos = await conPerfil((db, p) => datosParaDeuda(db, p.id));
  return (
    <>
      <div className="grid gap-1">
        <Enlace href="/deudas">Deudas</Enlace>
        <h1 className="text-2xl font-semibold">Nueva deuda</h1>
        <p className="text-muted-foreground">Una tarjeta de crédito, un préstamo o una compra a plazos.</p>
      </div>
      <FormularioDeuda accion={crear} hoy={hoy()} {...datos} />
    </>
  );
}
