import { notFound } from "next/navigation";
import { Enlace } from "@/components/enlace";
import { paraCampo } from "@/lib/dinero";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { detalleMeta } from "@/modules/metas/metas";
import { COMPARTIDO } from "@/modules/transacciones/catalogos";
import { opcionesMovimiento } from "@/modules/transacciones/consultas";
import { editar } from "../../acciones";
import { FormularioMeta } from "../../formulario-meta";

export const metadata = { title: "Editar meta" };

/** EP-8 HU-02 a HU-04. */
export default async function PaginaMetaEditar({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const datos = await conPerfil(async (db, p) => {
    const m = await detalleMeta(db, p.id, id);
    return m && { fila: m.fila, opciones: await opcionesMovimiento(db, p.id, [m.fila.destinoProductoId, m.fila.origenProductoId]) };
  });
  if (!datos) notFound();
  const { fila } = datos;
  const { productos, miembros } = datos.opciones;
  const monto = (m: string | null) => (m ? paraCampo(m) : "");
  return (
    <>
      <div className="grid gap-1">
        <Enlace href={`/metas/${id}`}>{fila.nombre}</Enlace>
        <h1 className="text-2xl font-semibold">Editar meta</h1>
        <p className="text-muted-foreground">Lo que ya llevas no cambia.</p>
      </div>
      <FormularioMeta
        accion={editar.bind(null, id)}
        datos={{ productos, miembros }}
        hoy={hoy()}
        inicial={{
          nombre: fila.nombre,
          descripcion: fila.descripcion ?? "",
          deQuien: fila.miembroId ? (miembros.find((m) => m.id === fila.miembroId)?.id ?? "") : COMPARTIDO,
          objetivo: paraCampo(fila.montoObjetivo),
          fechaObjetivo: fila.fechaObjetivo ?? "",
          prioridad: fila.prioridad,
          fuente: fila.fuenteFinanciamiento,
          destino: productos.find((x) => x.id === fila.destinoProductoId)?.id ?? "",
          estrategia: fila.estrategiaAportacion,
          aportacion: monto(fila.montoPorAportacion),
          periodicidad: fila.periodicidadAportacion ?? "",
          inicio: fila.fechaInicioAportacion ?? "",
          fin: fila.fechaFinAportacion ?? "",
          origen: productos.find((x) => x.id === fila.origenProductoId)?.id ?? "",
          sugerido: monto(fila.montoSugerido),
        }}
      />
    </>
  );
}
