import Link from "next/link";
import { notFound } from "next/navigation";
import { Casilla } from "@/components/casilla";
import { Datos } from "@/components/datos";
import { Enlace } from "@/components/enlace";
import { Formulario } from "@/components/formulario";
import { Monto } from "@/components/monto";
import { Seccion } from "@/components/seccion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatearMonto, type Moneda } from "@/lib/dinero";
import { fechaCorta, fechaLarga, hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { CONTRATOS, METODOS_PAGO, PERIODICIDADES, TIPOS_SERVICIO } from "@/modules/servicios/catalogos";
import { detalleServicio, type PagoServicio } from "@/modules/servicios/servicios";
import { NECESIDADES } from "@/modules/transacciones/catalogos";
import { actualizar, darBaja, reactivar } from "../acciones";

export const metadata = { title: "Servicio" };

const LISTO: Record<string, string> = { pagado: "Listo. Se registró el pago.", anotado: "Listo. Se anotó el pago, sin cambiar tus saldos." };

const Pagos = ({ nombre, pagos, moneda }: { nombre: string; pagos: PagoServicio[]; /** La del servicio. */ moneda: Moneda }) => (
  <ul aria-label={nombre} className="divide-y">
    {pagos.map((p) => (
      <li key={p.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
        <Enlace href={`/movimientos/${p.id}`}>{fechaLarga(p.fecha)}</Enlace>
        <span className="text-sm text-muted-foreground">
          {[!p.ocurrencia ? "Cargo extra" : p.ocurrencia !== p.fecha && `El del ${fechaCorta(p.ocurrencia)}`, p.estado === "Planeada" && p.moneda !== moneda && "Estimado"].filter(Boolean).join(" · ")}
        </span>
        <Monto valor={p.monto} moneda={p.moneda} className="ml-auto" />
      </li>
    ))}
  </ul>
);

/** EP-5 HU-04, y desde aquí HU-02, HU-03, HU-06 y HU-07. */
export default async function PaginaServicio({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ listo?: string }> }) {
  const [{ id }, { listo }] = await Promise.all([params, searchParams]);
  const fecha = hoy();
  const s = await conPerfil((db, p) => detalleServicio(db, p.id, id, fecha));
  if (!s) notFound();
  const { fila } = s;
  const activo = s.estado === "Activo";
  const siguiente = s.sinAnotar[0];
  return (
    <>
      <div className="grid gap-1">
        <Enlace href="/servicios">Servicios</Enlace>
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h1 className="min-w-0 text-2xl font-semibold break-words">{s.nombre}</h1>
          {!activo && <Badge variant="outline">Dado de baja</Badge>}
        </div>
        <p className="text-2xl font-semibold">
          <Monto valor={s.importe} moneda={s.moneda} />
        </p>
        <p className="text-muted-foreground">
          {PERIODICIDADES[s.periodicidad]}
          {s.periodicidad !== "Mensual" && `, ${formatearMonto(s.mensual, s.moneda)} al mes en promedio`}
        </p>
      </div>
      {listo && LISTO[listo] && (
        <p role="status" className="rounded-md border border-primary/30 bg-accent/50 px-3 py-2 text-sm">
          {LISTO[listo]}
        </p>
      )}
      {activo && (
        <div className="grid gap-3">
          {s.proxima && (
            <p>
              {s.proxima < fecha ? "Su pago era para el" : "Su próximo pago es el"} {fechaLarga(s.proxima)}
              {s.planeadoId ? ", y ya está anotado." : "."}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <Button asChild>
              <Link href={s.planeadoId ? `/movimientos/${s.planeadoId}/confirmar` : `/movimientos/nuevo?servicio=${id}`}>Ya lo pagué</Link>
            </Button>
            {siguiente && (
              <Button asChild variant="outline">
                <Link href={`/movimientos/nuevo?servicio=${id}&planeado=1`}>Anotar el del {fechaCorta(siguiente)}</Link>
              </Button>
            )}
          </div>
        </div>
      )}
      {(s.planeados.length > 0 || s.desactualizados > 0) && (
        <Seccion titulo="Por venir">
          <Pagos nombre="Por venir" pagos={s.planeados} moneda={s.moneda} />
          {activo && s.desactualizados > 0 && (
            <div className="grid gap-2 rounded-md border border-primary/30 bg-accent/50 px-3 py-2 text-sm">
              <p>
                {s.desactualizados === 1 ? "Un pago planeado tiene" : `${s.desactualizados} pagos planeados tienen`} un monto distinto de {formatearMonto(s.importe, s.moneda)}, el importe de hoy{s.equivale && ` (unos ${formatearMonto(s.equivale.importe, s.equivale.moneda)} con el último tipo de cambio)`}.
              </p>
              <Formulario accion={actualizar.bind(null, id)} boton="Ponerles el importe de hoy" variante="outline" />
            </div>
          )}
        </Seccion>
      )}
      <Seccion titulo="Pagos">{s.pagos.length > 0 ? <Pagos nombre="Pagos" pagos={s.pagos} moneda={s.moneda} /> : <p className="text-sm text-muted-foreground">Aún no hay pagos registrados.</p>}</Seccion>
      <Seccion titulo="Datos" accion={<Enlace href={`/servicios/${id}/editar`}>Editar</Enlace>}>
        <Datos
          datos={[
            ["Qué es", TIPOS_SERVICIO[s.tipo]],
            ["A quién se le paga", s.proveedor],
            ["Con qué se paga", s.producto],
            ["Cómo se paga", fila.metodoPago && (METODOS_PAGO[fila.metodoPago as keyof typeof METODOS_PAGO] ?? fila.metodoPago)],
            ["Categoría de sus gastos", s.categoria],
            ["De quién es", s.deQuien ?? "Compartido"],
            ["Qué tan necesario es", NECESIDADES[fila.necesidad]],
            ["Contrato", CONTRATOS[fila.tipoContrato]],
            ["Desde cuándo", fila.fechaContratacion && fechaLarga(fila.fechaContratacion)],
            ["Cuándo termina", fila.fechaFinContrato && fechaLarga(fila.fechaFinContrato)],
            ["Plazo mínimo", fila.plazoMinimo],
            ["Renovación", fila.renovacionAutomatica && "Se renueva solo"],
            ["Penalización por cancelar", fila.penalizable && (fila.metodoCalculoPenalizacion ?? "Sí")],
            ["Condiciones para cancelar", fila.condicionesCancelacion],
          ]}
        />
      </Seccion>
      {activo ? (
        <details className="group">
          <summary className="w-fit cursor-pointer text-sm text-primary underline-offset-4 hover:underline">Dar de baja</summary>
          <div className="grid gap-3 pt-4">
            {fila.penalizable && (
              <p role="note" className="rounded-md border border-destructive/40 px-3 py-2 text-sm">
                Este servicio cobra penalización si se cancela antes{fila.metodoCalculoPenalizacion ? `: ${fila.metodoCalculoPenalizacion}` : ""}. {fila.condicionesCancelacion}
              </p>
            )}
            <p className="text-sm text-muted-foreground">Deja de contar en tu total del mes. Sus pagos se conservan y lo puedes reactivar.</p>
            <Formulario accion={darBaja.bind(null, id)} boton="Dar de baja" variante="outline">
              {s.planeados.length > 0 && (
                <Casilla name="anular" defaultChecked>
                  Anular también {s.planeados.length === 1 ? "el pago planeado" : `los ${s.planeados.length} pagos planeados`}
                </Casilla>
              )}
            </Formulario>
          </div>
        </details>
      ) : (
        <Formulario accion={reactivar.bind(null, id)} boton="Reactivar" variante="outline" />
      )}
    </>
  );
}
