import { Enlace } from "@/components/enlace";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { opcionesMovimiento } from "@/modules/transacciones/consultas";
import { crear } from "../acciones";
import { FormularioMeta } from "../formulario-meta";

export const metadata = { title: "Nueva meta" };

/** EP-8 HU-01. */
export default async function PaginaMetaNueva() {
  const { productos, miembros } = await conPerfil((db, p) => opcionesMovimiento(db, p.id));
  return (
    <>
      <div className="grid gap-1">
        <Enlace href="/metas">Metas</Enlace>
        <h1 className="text-2xl font-semibold">Nueva meta</h1>
        <p className="text-muted-foreground">Algo para lo que quieres juntar dinero.</p>
      </div>
      <FormularioMeta accion={crear} datos={{ productos, miembros }} hoy={hoy()} />
    </>
  );
}
