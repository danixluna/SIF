import { notFound } from "next/navigation";
import { Enlace } from "@/components/enlace";
import { esCero, esNegativo, paraCampo } from "@/lib/dinero";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { detalleDeuda } from "@/modules/deudas/deudas";
import { editar } from "../../acciones";
import { datosParaDeuda } from "../../datos";
import { FormularioDeuda } from "../../formulario-deuda";

export const metadata = { title: "Editar deuda" };

/** EP-4 HU-02. */
export default async function PaginaEditarDeuda({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const datos = await conPerfil(async (db, p) => {
    const detalle = await detalleDeuda(db, p.id, id, hoy());
    return detalle && { detalle, opciones: await datosParaDeuda(db, p.id) };
  });
  if (!datos) notFound();
  const { deuda: d, titulares } = datos.detalle;
  return (
    <>
      <div className="grid gap-1">
        <Enlace href={`/deudas/${id}`} className="w-fit">
          Volver a la deuda
        </Enlace>
        <h1 className="min-w-0 break-words text-2xl font-semibold">{d.nombre}</h1>
      </div>
      <FormularioDeuda
        accion={editar.bind(null, id)}
        hoy={hoy()}
        {...datos.opciones}
        inicial={{
          tipo: d.tipo,
          nombre: d.nombre,
          contraparteId: d.contraparteId,
          titulares: Object.fromEntries(titulares.map((t) => [t.id, t.porcentaje])),
          vencimiento: d.fechaVencimiento ?? "",
          pagoEsperado: d.pagoEsperado ? paraCampo(d.pagoEsperado) : "",
          periodicidad: d.periodicidad ?? "",
          generaIntereses: d.generaIntereses,
          tasa: d.tasa?.replace(/\.?0+$/, "") ?? "",
          montoOriginal: paraCampo(d.montoOriginal),
          pagadoAntes: esCero(d.pagadoAntes) ? "" : paraCampo(d.pagadoAntes),
          cicloDias: String(d.cicloDias ?? ""),
          corteReferencia: d.corteReferencia ?? "",
          diasParaPagar: String(d.diasParaPagar ?? ""),
          diaCorte: String(d.diaCorte ?? ""),
          diaLimite: String(d.diaLimitePago ?? ""),
          limiteCredito: d.limiteCredito ? paraCampo(d.limiteCredito) : "",
          saldo: esCero(d.saldoPendiente) || esNegativo(d.saldoPendiente) ? "" : d.saldoPendiente,
        }}
      />
      <p className="text-sm text-muted-foreground">Cambia quién debe solo para corregir un error de captura: la corrección vale para toda su historia. Lo que se debe no se edita aquí: cambia con pagos y cargos, o se cuadra desde la deuda.</p>
    </>
  );
}
