import { notFound } from "next/navigation";
import { Enlace } from "@/components/enlace";
import { Formulario } from "@/components/formulario";
import { Seccion } from "@/components/seccion";
import { esCero } from "@/lib/dinero";
import { conPerfil } from "@/lib/sesion";
import { detalleInversion, LIQUIDEZ, RIESGOS } from "@/modules/productos/inversiones";
import { desactivar, reactivar } from "../../../cuentas/acciones";
import { CamposTitulares } from "../../../cuentas/campos-titulares";
import { datosParaCuenta } from "../../../cuentas/datos";
import { editar } from "../../acciones";
import { CamposInversion } from "../../campos-inversion";

export const metadata = { title: "Editar inversión" };

/** EP-3 HU-03 y HU-08. */
export default async function PaginaEditarInversion({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const datos = await conPerfil(async (db, p) => {
    const detalle = await detalleInversion(db, p.id, id);
    return detalle && { detalle, opciones: await datosParaCuenta(db, p.id) };
  });
  if (!datos) notFound();
  const { detalle, opciones } = datos;
  const { inversion } = detalle;
  const activa = detalle.estado === "Activo";
  return (
    <>
      <div className="grid gap-1">
        <Enlace href={`/inversiones/${id}`} className="w-fit">
          Volver a la inversión
        </Enlace>
        <h1 className="min-w-0 break-words text-2xl font-semibold">{inversion.nombre}</h1>
      </div>
      {activa && (
        <Formulario accion={editar.bind(null, id)} boton="Guardar cambios">
          <CamposInversion instituciones={opciones.instituciones} tiposInstitucion={opciones.tiposInstitucion} liquidez={Object.entries(LIQUIDEZ)} riesgos={Object.entries(RIESGOS)} inicial={inversion} />
          <CamposTitulares miembros={opciones.miembros} propuesta={opciones.propuesta} actuales={Object.fromEntries(detalle.titulares.map((t) => [t.id, t.porcentaje]))} />
          <p className="text-sm text-muted-foreground">Cambia de quién es solo para corregir un error de captura: la corrección vale para toda su historia.</p>
        </Formulario>
      )}
      <Seccion titulo={activa ? "Desactivar" : "Reactivar"}>
        {activa && !esCero(inversion.valorActual) ? (
          <p className="text-sm">
            Para desactivarla, su valor debe quedar en 0: retira el dinero a una cuenta o <Enlace href={`/inversiones/${id}#valuar`}>actualiza su valor</Enlace>.
          </p>
        ) : (
          <>
            <p className="text-sm">{activa ? "Deja de aparecer, pero conserva su historia. La puedes reactivar después." : "Vuelve a aparecer en tus cuentas."}</p>
            <Formulario accion={(activa ? desactivar : reactivar).bind(null, id)} boton={activa ? "Desactivar" : "Reactivar"} variante={activa ? "destructive" : "default"} />
          </>
        )}
      </Seccion>
    </>
  );
}
