import { notFound } from "next/navigation";
import { Barra } from "@/components/barra";
import { Casilla } from "@/components/casilla";
import { Datos } from "@/components/datos";
import { Enlace } from "@/components/enlace";
import { Formulario } from "@/components/formulario";
import { Cifras, Monto } from "@/components/monto";
import { Seccion } from "@/components/seccion";
import { Badge } from "@/components/ui/badge";
import { aEntero, esCero, esNegativo, formatearMonto, restarMontos } from "@/lib/dinero";
import { fechaCorta, fechaLarga, hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { PRIORIDADES } from "@/modules/metas/catalogos";
import { MODALIDADES_DEUDA, nombreMes, soloMes, TIPOS_CONCEPTO } from "@/modules/presupuesto/catalogos";
import { verConcepto, type MovimientoDelPlan } from "@/modules/presupuesto/presupuestos";
import { PERIODICIDADES } from "@/modules/servicios/catalogos";
import { alCorriente, generar, quitar, recuperar } from "../../acciones";

export const metadata = { title: "Renglón del presupuesto" };

const Lista = ({ nombre, movimientos }: { nombre: string; movimientos: MovimientoDelPlan[] }) => (
  <ul aria-label={nombre} className="divide-y">
    {movimientos.map((m) => (
      <li key={m.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
        <Enlace href={`/movimientos/${m.id}`}>{fechaLarga(m.fecha)}</Enlace>
        <span className="min-w-0 text-sm break-words text-muted-foreground">{m.nombre}</span>
        <Monto valor={m.monto} moneda={m.moneda} className="ml-auto" />
      </li>
    ))}
  </ul>
);

/** La diferencia en porcentaje de lo planeado, con dos decimales y mitad hacia arriba (CP-53). */
function enPorcentaje(diferencia: string, esperado: string): string | null {
  const [d, e] = [aEntero(diferencia), aEntero(esperado)];
  if (e <= 0n) return null;
  const centesimas = ((d < 0n ? -d : d) * 20_000n + e) / (2n * e);
  return `${d < 0n ? "−" : "+"}${centesimas / 100n}.${String(centesimas % 100n).padStart(2, "0")} %`;
}

/** EP-9 HU-06, y desde aquí HU-03 a HU-05. */
export default async function PaginaConcepto({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = await conPerfil((db, p) => verConcepto(db, p.id, id, hoy()));
  if (!c) notFound();
  const { fila } = c;
  const diferencia = restarMontos(c.real, [c.esperado]);
  const pct = enPorcentaje(diferencia, c.esperado);
  const editable = c.abierto && !c.metaId;
  const pesos = (m: string) => formatearMonto(m, "MXN");
  return (
    <>
      <div className="grid gap-1">
        <Enlace href={`/presupuesto?mes=${c.periodo}`}>Presupuesto de {nombreMes(c.periodo)}</Enlace>
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h1 className="min-w-0 text-2xl font-semibold break-words">{c.nombre}</h1>
          <Badge variant="secondary">{TIPOS_CONCEPTO[c.tipo]}</Badge>
          {!c.activo && <Badge variant="outline">Fuera del plan</Badge>}
          {!c.abierto && <Badge variant="outline">Mes cerrado</Badge>}
        </div>
      </div>
      {c.activo && (
        <Seccion titulo={`En ${soloMes(c.periodo)}`}>
          <Cifras
            moneda="MXN"
            cifras={[
              ["Planeado", c.esperado],
              ["Va", c.real],
            ]}
          />
          <Barra va={c.real} total={c.esperado} excedido={aEntero(diferencia) > 0n && (c.tipo === "GastoOperativo" || c.tipo === "Servicio")} />
          <p className="text-sm text-muted-foreground">
            {esCero(diferencia) ? "Justo lo planeado." : `Diferencia: ${esNegativo(diferencia) ? "" : "+"}${pesos(diferencia)}${pct ? ` (${pct})` : ""}.`}
            {c.veces > 1 && ` Son ${c.veces} veces de ${pesos(c.monto)}.`}
          </p>
        </Seccion>
      )}
      {c.abierto && c.activo && (c.montoHoy || c.distintos > 0) && (
        <div className="grid gap-2 rounded-md border border-primary/30 bg-accent/50 px-3 py-2 text-sm">
          <p>
            {c.montoHoy
              ? `${fila.modalidadDeuda === "PagoMinimo" ? "El pago mínimo" : "Lo que se debe"} ahora es ${pesos(c.montoHoy)}, y aquí dice ${pesos(c.monto)}.`
              : `${c.distintos === 1 ? "Un movimiento planeado tiene" : `${c.distintos} movimientos planeados tienen`} un monto distinto de ${pesos(c.monto)}.`}
          </p>
          <Formulario accion={alCorriente.bind(null, id)} boton={c.montoHoy ? "Actualizarlo" : c.distintos === 1 ? "Ponerle este monto" : "Ponerles este monto"} variante="outline" />
        </div>
      )}
      {(c.planeadas.length > 0 || (c.abierto && c.activo && c.sinAnotar.length > 0)) && (
        <Seccion titulo="Por venir">
          {c.planeadas.length > 0 && <Lista nombre="Por venir" movimientos={c.planeadas} />}
          {c.abierto && c.activo && c.sinAnotar.length > 0 && (
            <div className="grid gap-2">
              <p className="text-sm text-muted-foreground">
                {c.sinAnotar.length === 1 ? `Falta anotar el del ${fechaCorta(c.sinAnotar[0]!)}.` : `Falta anotar ${c.sinAnotar.length}: ${c.sinAnotar.map(fechaCorta).join(", ")}.`}
              </p>
              <Formulario accion={generar.bind(null, c.presupuestoId, id)} boton={c.sinAnotar.length === 1 ? "Anotarlo" : "Anotarlos"} variante="outline" />
            </div>
          )}
        </Seccion>
      )}
      <Seccion titulo="Lo que cuenta aquí">{c.hechos.length > 0 ? <Lista nombre="Lo que cuenta aquí" movimientos={c.hechos} /> : <p className="text-sm text-muted-foreground">Aún nada.</p>}</Seccion>
      <Seccion titulo="Datos" accion={editable && c.activo ? <Enlace href={`/presupuesto/conceptos/${id}/editar`}>Editar</Enlace> : undefined}>
        <Datos
          datos={[
            ["Cada vez", pesos(c.monto)],
            ["Cada cuándo", PERIODICIDADES[c.periodicidad as keyof typeof PERIODICIDADES]],
            ["Cuánto se paga", fila.modalidadDeuda && MODALIDADES_DEUDA[fila.modalidadDeuda]],
            ["Fechas del mes", c.fechas.map(fechaCorta).join(", ")],
            ["Categoría", c.categoria],
            ["De quién es", c.deQuien ?? "Del hogar"],
            [c.tipo === "IngresoEsperado" ? "A dónde llega" : "De dónde sale", c.cuenta],
            ["Prioridad", fila.prioridad && PRIORIDADES[fila.prioridad as keyof typeof PRIORIDADES]],
            ["Obligatorio", c.obligatorio && "Sí"],
            ["Se copia al mes siguiente", fila.fechaFin && !c.metaId && "No"],
            ["Viene de la meta", c.metaId && <Enlace href={`/metas/${c.metaId}`}>{c.meta}</Enlace>],
            ["Viene del servicio", fila.servicioId && <Enlace href={`/servicios/${fila.servicioId}`}>Ver el servicio</Enlace>],
            ["Viene de la deuda", fila.deudaId && <Enlace href={`/deudas/${fila.deudaId}`}>Ver la deuda</Enlace>],
          ]}
        />
      </Seccion>
      {c.metaId && c.abierto && <p className="text-sm text-muted-foreground">Se cambia desde su meta.</p>}
      {editable &&
        (c.activo ? (
          <details className="group">
            <summary className="w-fit cursor-pointer text-sm text-primary underline-offset-4 hover:underline">Quitar del presupuesto</summary>
            <div className="grid gap-3 pt-4">
              <p className="text-sm text-muted-foreground">Lo que ya registraste no cambia.</p>
              <Formulario accion={quitar.bind(null, id, c.periodo)} boton="Quitar" variante="outline">
                {c.planeadas.length > 0 && (
                  <Casilla name="anular" defaultChecked>
                    Anular también {c.planeadas.length === 1 ? "el movimiento planeado" : `los ${c.planeadas.length} movimientos planeados`}
                  </Casilla>
                )}
              </Formulario>
            </div>
          </details>
        ) : (
          <Formulario accion={recuperar.bind(null, id)} boton="Regresarlo al plan" variante="outline" />
        ))}
    </>
  );
}
