import { redirect } from "next/navigation";
import { Enlace } from "@/components/enlace";
import { Formulario } from "@/components/formulario";
import { Monto } from "@/components/monto";
import { fechaLarga } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { esPeriodo, nombreMes, soloMes, sumarMeses } from "@/modules/presupuesto/catalogos";
import { pendientesDelMes } from "@/modules/presupuesto/presupuestos";
import { cerrar } from "../acciones";

export const metadata = { title: "Cerrar el mes" };

/** EP-9 HU-07. */
export default async function PaginaCerrar({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { mes } = await searchParams;
  if (!esPeriodo(mes)) redirect("/presupuesto");
  const datos = await conPerfil((db, p) => pendientesDelMes(db, p.id, mes));
  if (!datos) redirect(`/presupuesto?mes=${mes}`);
  const { pendientes } = datos;
  return (
    <>
      <div className="grid gap-1">
        <Enlace href={`/presupuesto?mes=${mes}`}>Presupuesto de {nombreMes(mes)}</Enlace>
        <h1 className="text-2xl font-semibold">Cerrar {soloMes(mes)}</h1>
        <p className="text-muted-foreground">Su plan ya no cambia. Si después falta algo, lo puedes reabrir mientras no cierres otro mes.</p>
      </div>
      <Formulario accion={cerrar.bind(null, mes)} boton={`Cerrar ${soloMes(mes)}`}>
        {pendientes.length === 0 ? (
          <p>No quedó nada pendiente.</p>
        ) : (
          <>
            <p>
              {pendientes.length === 1 ? "Un movimiento planeado no pasó" : `${pendientes.length} movimientos planeados no pasaron`}. Si alguno sí ocurrió, ábrelo y confírmalo antes de cerrar.
            </p>
            <ul aria-label="Pendientes" className="divide-y rounded-lg border bg-card">
              {pendientes.map((x) => (
                <li key={x.id} className="grid gap-2 px-4 py-3">
                  <span className="flex flex-wrap items-baseline gap-x-3">
                    <Enlace href={`/movimientos/${x.id}`}>{x.nombre}</Enlace>
                    <span className="text-sm text-muted-foreground">{fechaLarga(x.fecha)}</span>
                    <Monto valor={x.monto} moneda={x.moneda} className="ml-auto" />
                  </span>
                  <fieldset className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
                    <legend className="sr-only">Qué pasa con {x.nombre}</legend>
                    {[
                      ["mover", `Pasarlo a ${soloMes(sumarMeses(mes, 1))}`],
                      ["anular", "Ya no va a pasar"],
                    ].map(([valor, texto]) => (
                      <label key={valor} className="flex items-center gap-2">
                        <input type="radio" name={`pendiente_${x.id}`} value={valor} defaultChecked={valor === "mover"} className="size-4 accent-primary" />
                        {texto}
                      </label>
                    ))}
                  </fieldset>
                </li>
              ))}
            </ul>
          </>
        )}
      </Formulario>
    </>
  );
}
