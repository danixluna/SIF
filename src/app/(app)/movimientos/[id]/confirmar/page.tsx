import { notFound, redirect } from "next/navigation";
import { Enlace } from "@/components/enlace";
import { paraCampo } from "@/lib/dinero";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { TIPOS_CONTRAPARTE } from "@/modules/contrapartes/contrapartes";
import { opciones } from "@/modules/transacciones/catalogos";
import { detalleMovimiento, opcionesMovimiento } from "@/modules/transacciones/consultas";
import { confirmar } from "../../acciones";
import { tituloMovimiento } from "../../importe";
import { inicialDe } from "../../inicial";
import { FormularioMovimiento } from "../../nuevo/formulario-movimiento";

export const metadata = { title: "Confirmar movimiento" };

/** EP-10 HU-03. */
export default async function PaginaConfirmar({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const datos = await conPerfil(async (db, p) => {
    const m = await detalleMovimiento(db, p.id, id);
    return m && { m, opciones: await opcionesMovimiento(db, p.id, [m.fila.productoOrigenId, m.fila.productoDestinoId]) };
  });
  if (!datos) notFound();
  const { m } = datos;
  if (m.estado !== "Planeada") redirect(`/movimientos/${id}`);
  const inicial = inicialDe(m, datos.opciones, { monto: paraCampo(m.monto), montoDestino: "" });
  return (
    <>
      <div className="grid gap-1">
        <Enlace href={`/movimientos/${id}`}>{tituloMovimiento(m)}</Enlace>
        <h1 className="text-2xl font-semibold">Confirmar movimiento</h1>
        <p className="text-muted-foreground">Revisa la fecha y el monto reales. Al confirmarlo cambia el saldo de tus cuentas.</p>
      </div>
      <FormularioMovimiento modo="confirmar" datos={datos.opciones} tiposContraparte={opciones(TIPOS_CONTRAPARTE)} hoy={hoy()} tipoInicial={m.tipo} cuentaInicial={inicial.cuenta} fechaInicial={m.fecha < hoy() ? m.fecha : hoy()} accion={confirmar.bind(null, id)} inicial={inicial} />
    </>
  );
}
