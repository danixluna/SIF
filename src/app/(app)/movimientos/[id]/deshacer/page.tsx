import { notFound, redirect } from "next/navigation";
import { Enlace } from "@/components/enlace";
import { paraCampo } from "@/lib/dinero";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { detalleMovimiento } from "@/modules/transacciones/consultas";
import { ajustesPosteriores, partesDelGasto, pendiente } from "@/modules/transacciones/correcciones";
import { tituloMovimiento } from "../../importe";
import { AvisoAjustes } from "../avisos";
import { FormularioDeshacer } from "./formulario-deshacer";

export const metadata = { title: "Deshacer movimiento" };

/** EP-10 HU-10. */
export default async function PaginaDeshacer({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const datos = await conPerfil(async (db, p) => {
    const m = await detalleMovimiento(db, p.id, id);
    return m && { m, partes: await partesDelGasto(db, p.id, id), ajustes: await ajustesPosteriores(db, p.id, id), ...(await pendiente(db, p.id, id)) };
  });
  if (!datos) notFound();
  const { m, partes, ajustes, queda, quedaDestino, monedaDestino } = datos;
  if (m.esReversion || m.deshecho === "todo" || m.estado !== "Confirmada") redirect(`/movimientos/${id}`);
  return (
    <>
      <div className="grid gap-1">
        <Enlace href={`/movimientos/${id}`}>{tituloMovimiento(m)}</Enlace>
        <h1 className="text-2xl font-semibold">{m.tipo === "Ajuste" ? "Deshacer ajuste" : "Deshacer o devolver"}</h1>
        <p className="text-muted-foreground">Todo o una parte. El movimiento original queda en la historia.</p>
        {m.aMeses && !m.aMeses.cancelada && (
          <p className="text-sm">Es una compra a {m.aMeses.meses} meses. Si la deshaces completa, también se quitan sus mensualidades. Si solo regresó una parte, baja lo que se debe y las mensualidades siguen igual.</p>
        )}
        {!m.corregidoPor && !(m.aMeses && m.tipo === "Ajuste") && (
          <p className="text-sm text-muted-foreground">
            ¿Solo está mal la cuenta, el monto o la fecha? <Enlace href={`/movimientos/${id}/corregir`}>Corrígelo</Enlace> en un paso.
          </p>
        )}
      </div>
      <AvisoAjustes ajustes={ajustes} />
      <FormularioDeshacer
        id={id}
        clase={m.esCobro ? "Cobro" : m.tipo}
        origen={m.origen}
        destino={m.destino}
        moneda={m.moneda}
        monedaDestino={monedaDestino}
        queda={paraCampo(queda)}
        quedaDestino={quedaDestino && paraCampo(quedaDestino)}
        partes={partes}
        fecha={m.fecha}
        hoy={hoy()}
      />
    </>
  );
}
