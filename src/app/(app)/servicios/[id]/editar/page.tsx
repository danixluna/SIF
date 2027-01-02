import { notFound } from "next/navigation";
import { Enlace } from "@/components/enlace";
import { paraCampo } from "@/lib/dinero";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { TIPOS_CONTRAPARTE } from "@/modules/contrapartes/contrapartes";
import { detalleServicio } from "@/modules/servicios/servicios";
import { COMPARTIDO, opciones } from "@/modules/transacciones/catalogos";
import { opcionesMovimiento } from "@/modules/transacciones/consultas";
import { editar } from "../../acciones";
import { FormularioServicio } from "../../formulario-servicio";

export const metadata = { title: "Editar servicio" };

/** EP-5 HU-02. */
export default async function PaginaServicioEditar({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const datos = await conPerfil(async (db, p) => {
    const s = await detalleServicio(db, p.id, id, hoy());
    return s && { s, opciones: await opcionesMovimiento(db, p.id, [s.fila.productoId]) };
  });
  if (!datos) notFound();
  const { productos, categorias, miembros, contrapartes } = datos.opciones;
  const { fila } = datos.s;
  return (
    <>
      <div className="grid gap-1">
        <Enlace href={`/servicios/${id}`}>{fila.nombre}</Enlace>
        <h1 className="text-2xl font-semibold">Editar servicio</h1>
        <p className="text-muted-foreground">Lo que ya pagaste no cambia.</p>
      </div>
      <FormularioServicio
        hoy={hoy()}
        accion={editar.bind(null, id)}
        datos={{ productos, categorias, miembros, contrapartes }}
        tiposContraparte={opciones(TIPOS_CONTRAPARTE)}
        inicial={{
          nombre: fila.nombre,
          proveedor: fila.proveedorId,
          tipo: fila.tipo,
          importe: paraCampo(fila.importeActual),
          moneda: fila.moneda,
          fechaPago: fila.fechaPago,
          ultimoPago: fila.fechaPagoHecha,
          conPagos: datos.s.conPagos,
          periodicidad: fila.periodicidad,
          // Lo que ya no está activo queda por elegir.
          producto: productos.find((x) => x.id === fila.productoId)?.id ?? "",
          categoria: categorias.find((x) => x.id === fila.categoriaId)?.id ?? "",
          metodo: fila.metodoPago ?? "",
          deQuien: fila.ambitoPredeterminado === "Compartido" ? COMPARTIDO : (miembros.find((x) => x.id === fila.miembroPredeterminadoId)?.id ?? ""),
          necesidad: fila.necesidad,
          contratacion: fila.fechaContratacion ?? "",
          contrato: fila.tipoContrato,
          finContrato: fila.fechaFinContrato ?? "",
          plazoMinimo: fila.plazoMinimo ?? "",
          renovacion: fila.renovacionAutomatica,
          penalizable: fila.penalizable,
          condiciones: fila.condicionesCancelacion ?? "",
          penalizacion: fila.metodoCalculoPenalizacion ?? "",
        }}
      />
    </>
  );
}
