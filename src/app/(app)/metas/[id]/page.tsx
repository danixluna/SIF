import Link from "next/link";
import { notFound } from "next/navigation";
import { Barra } from "@/components/barra";
import { Casilla } from "@/components/casilla";
import { Datos } from "@/components/datos";
import { Enlace } from "@/components/enlace";
import { Formulario } from "@/components/formulario";
import { Cifras } from "@/components/monto";
import { Seccion } from "@/components/seccion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { esCero, formatearMonto, sinCeros, type Moneda } from "@/lib/dinero";
import { fechaLarga } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { ESTADOS_META, ESTRATEGIAS, FUENTES, PRIORIDADES, type EstadoMeta } from "@/modules/metas/catalogos";
import { CAMBIOS, detalleMeta, type MovimientoMeta } from "@/modules/metas/metas";
import { PERIODICIDADES } from "@/modules/servicios/catalogos";
import { cambiarEstado } from "../acciones";

export const metadata = { title: "Meta" };

const Movimientos = ({ nombre, lista, moneda }: { nombre: string; lista: MovimientoMeta[]; moneda: Moneda }) => (
  <ul aria-label={nombre} className="divide-y">
    {lista.map((x) => (
      <li key={x.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
        <Enlace href={`/movimientos/${x.id}`}>{fechaLarga(x.fecha)}</Enlace>
        <span className="min-w-0 text-sm break-words text-muted-foreground">{[x.sentido === "Retiro" ? "Retiro" : "Aportación", x.cuenta].filter(Boolean).join(" · ")}</span>
        <span className="ml-auto whitespace-nowrap tabular-nums">
          {x.sentido === "Retiro" ? "−" : "+"}
          {formatearMonto(x.monto, moneda)}
        </span>
      </li>
    ))}
  </ul>
);

const ACCION: Record<EstadoMeta, string> = { Planeada: "", Activa: "Activar", Pausada: "Poner en pausa", Cumplida: "Marcar como cumplida", Cancelada: "Cancelar la meta" };

/** EP-8 HU-05, y desde aquí HU-06, HU-07 y HU-09. */
export default async function PaginaMeta({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const m = await conPerfil((db, p) => detalleMeta(db, p.id, id));
  if (!m) notFound();
  const { fila } = m;
  const dinero = (x: string | null) => x && formatearMonto(x, m.moneda);
  const programada = fila.estrategiaAportacion === "Programada";
  const cambios = CAMBIOS[m.estado].filter((e) => e !== "Cumplida" && !(e === "Activa" && m.yaNoAlcanza));
  const aportar = `/movimientos/nuevo?tipo=${fila.destinoProductoId ? `Transferencia&destino=${fila.destinoProductoId}${fila.origenProductoId ? `&cuenta=${fila.origenProductoId}` : ""}` : "Transferencia"}&meta=${id}`;
  return (
    <>
      <div className="grid gap-1">
        <Enlace href="/metas">Metas</Enlace>
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h1 className="min-w-0 text-2xl font-semibold break-words">{m.nombre}</h1>
          {m.estado !== "Activa" && <Badge variant="outline">{ESTADOS_META[m.estado]}</Badge>}
        </div>
        {fila.descripcion && <p className="text-muted-foreground">{fila.descripcion}</p>}
      </div>
      <Seccion titulo={`Llevas ${sinCeros(m.avance)} %`}>
        <Barra va={m.acumulado} total={m.objetivo} />
        <Cifras
          moneda={m.moneda}
          cifras={[
            ["Llevas", m.acumulado],
            ["Quieres juntar", m.objetivo],
            esCero(m.excedente) ? ["Faltan", m.faltante] : ["De más", m.excedente],
          ]}
        />
      </Seccion>
      {m.alcanzada && (
        <div className="grid gap-2 rounded-md border border-primary/30 bg-accent/50 px-3 py-2 text-sm">
          <p>¡Ya juntaste lo que querías! Si terminaste, márcala como cumplida. Lo que llevas se conserva.</p>
          <Formulario accion={cambiarEstado.bind(null, id, "Cumplida")} boton="Marcar como cumplida" />
        </div>
      )}
      {m.yaNoAlcanza && (
        <div className="grid gap-2 rounded-md border border-primary/30 bg-accent/50 px-3 py-2 text-sm">
          <p>Está cumplida, pero después se deshizo o se retiró una parte y faltan {dinero(m.faltante)}.</p>
          <Formulario accion={cambiarEstado.bind(null, id, "Activa")} boton="Activarla otra vez" variante="outline" />
        </div>
      )}
      {m.estado !== "Cancelada" && m.estado !== "Planeada" && (
        <div className="flex flex-wrap gap-3">
          <Button asChild>
            <Link href={aportar}>Aportar</Link>
          </Button>
          {!esCero(m.acumulado) && fila.destinoProductoId && (
            <Button asChild variant="outline">
              <Link href={`/movimientos/nuevo?tipo=Transferencia&cuenta=${fila.destinoProductoId}&meta=${id}`}>Retirar</Link>
            </Button>
          )}
        </div>
      )}
      {m.planeados.length > 0 && (
        <Seccion titulo="Por venir">
          <Movimientos nombre="Por venir" lista={m.planeados} moneda={m.moneda} />
        </Seccion>
      )}
      <Seccion titulo="Aportaciones y retiros">
        {m.movimientos.length > 0 ? (
          <Movimientos nombre="Aportaciones y retiros" lista={m.movimientos} moneda={m.moneda} />
        ) : (
          <p className="text-sm text-muted-foreground">Aún no hay. También puedes ligar un ingreso o una transferencia que ya registraste: ábrelo y elige esta meta.</p>
        )}
      </Seccion>
      <Seccion titulo="Datos" accion={<Enlace href={`/metas/${id}/editar`}>Editar</Enlace>}>
        <Datos
          datos={[
            ["De quién es", m.deQuien ?? "Del hogar"],
            ["Dónde se junta", m.destino],
            ["Para cuándo", m.fechaObjetivo && fechaLarga(m.fechaObjetivo)],
            ["Prioridad", PRIORIDADES[m.prioridad]],
            ["Con qué dinero", FUENTES[fila.fuenteFinanciamiento]],
            ["Cómo vas a ahorrar", ESTRATEGIAS[fila.estrategiaAportacion]],
            ["Cada aportación", programada ? `${dinero(fila.montoPorAportacion)}, ${PERIODICIDADES[fila.periodicidadAportacion!].toLowerCase()}` : fila.montoSugerido && `Unos ${dinero(fila.montoSugerido)}`],
            ["Desde", programada && fechaLarga(fila.fechaInicioAportacion!)],
            ["Hasta", fila.fechaFinAportacion && fechaLarga(fila.fechaFinAportacion)],
          ]}
        />
      </Seccion>
      {cambios.length > 0 && (
        <details className="group" open={m.estado !== "Activa" && m.estado !== "Cumplida"}>
          <summary className="w-fit cursor-pointer text-sm text-primary underline-offset-4 hover:underline">Cambiar su estado</summary>
          <div className="grid gap-3 pt-4">
            <p className="text-sm text-muted-foreground">Lo que llevas se conserva.{programada && " En pausa o cancelada, su aportación sale del presupuesto."}</p>
            <div className="flex flex-wrap gap-x-8 gap-y-4">
              {cambios.map((e) => (
                <Formulario key={e} accion={cambiarEstado.bind(null, id, e)} boton={m.estado === "Pausada" && e === "Activa" ? "Reanudar" : ACCION[e]} variante="outline">
                  {e !== "Activa" && m.planeados.length > 0 && (
                    <Casilla name="anular" defaultChecked>
                      Anular también {m.planeados.length === 1 ? "la aportación planeada" : `las ${m.planeados.length} planeadas`}
                    </Casilla>
                  )}
                </Formulario>
              ))}
            </div>
          </div>
        </details>
      )}
    </>
  );
}
