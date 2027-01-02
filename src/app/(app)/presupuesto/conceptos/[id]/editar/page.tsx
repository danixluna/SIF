import { notFound, redirect } from "next/navigation";
import { Enlace } from "@/components/enlace";
import { paraCampo } from "@/lib/dinero";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { verConcepto } from "@/modules/presupuesto/presupuestos";
import { COMPARTIDO } from "@/modules/transacciones/catalogos";
import { opcionesMovimiento } from "@/modules/transacciones/consultas";
import { editar } from "../../../acciones";
import { FormularioConcepto } from "../../../formulario-concepto";

export const metadata = { title: "Editar renglón" };

/** EP-9 HU-03. */
export default async function PaginaConceptoEditar({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const datos = await conPerfil(async (db, p) => {
    const c = await verConcepto(db, p.id, id, hoy());
    return c && { c, opciones: await opcionesMovimiento(db, p.id, [c.fila.productoId, c.fila.destinoProductoId, c.fila.deudaId]) };
  });
  if (!datos) notFound();
  const { c } = datos;
  if (!c.abierto || !c.activo || c.metaId) redirect(`/presupuesto/conceptos/${id}`);
  const { fila } = c;
  const { productos, categorias, miembros } = datos.opciones;
  const deuda = productos.find((x) => x.id === fila.deudaId);
  return (
    <>
      <div className="grid gap-1">
        <Enlace href={`/presupuesto/conceptos/${id}`}>{c.nombre}</Enlace>
        <h1 className="text-2xl font-semibold">Editar renglón</h1>
        <p className="text-muted-foreground">Cambia este mes y los que copies de él. Los anteriores se quedan como estaban.</p>
      </div>
      <FormularioConcepto
        accion={editar.bind(null, id)}
        periodo={c.periodo}
        datos={{ productos, categorias, miembros }}
        servicios={[]}
        tipoInicial={c.tipo}
        inicial={{
          nombre: fila.nombre,
          monto: paraCampo(fila.montoEsperado),
          categoria: fila.categoriaId,
          deQuien: fila.miembroId ? (miembros.find((m) => m.id === fila.miembroId)?.id ?? "") : miembros.length > 1 ? COMPARTIDO : miembros[0]!.id,
          periodicidad: fila.periodicidad,
          fecha: fila.fechaInicio ?? "",
          soloEsteMes: fila.fechaFin !== null,
          cuenta: productos.find((x) => x.id === fila.productoId)?.id ?? "",
          destino: productos.find((x) => x.id === fila.destinoProductoId)?.id ?? "",
          modalidad: fila.modalidadDeuda ?? "",
          prioridad: fila.prioridad ?? "",
          obligatorio: fila.obligatorio,
          ligadoA: fila.servicioId ? fila.nombre : deuda?.nombre,
          esTarjeta: deuda?.esTarjeta,
        }}
      />
    </>
  );
}
