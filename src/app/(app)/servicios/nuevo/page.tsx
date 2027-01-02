import { Enlace } from "@/components/enlace";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { TIPOS_CONTRAPARTE } from "@/modules/contrapartes/contrapartes";
import { opciones } from "@/modules/transacciones/catalogos";
import { opcionesMovimiento } from "@/modules/transacciones/consultas";
import { crear } from "../acciones";
import { FormularioServicio } from "../formulario-servicio";

export const metadata = { title: "Nuevo servicio" };

/** EP-5 HU-01. */
export default async function PaginaServicioNuevo() {
  const { productos, categorias, miembros, contrapartes } = await conPerfil((db, p) => opcionesMovimiento(db, p.id));
  return (
    <>
      <div className="grid gap-1">
        <Enlace href="/servicios">Servicios</Enlace>
        <h1 className="text-2xl font-semibold">Nuevo servicio</h1>
        <p className="text-muted-foreground">Algo que pagas cada cierto tiempo: internet, luz, renta, una suscripción.</p>
      </div>
      <FormularioServicio hoy={hoy()} accion={crear} datos={{ productos, categorias, miembros, contrapartes }} tiposContraparte={opciones(TIPOS_CONTRAPARTE)} />
    </>
  );
}
