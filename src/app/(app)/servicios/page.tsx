import Link from "next/link";
import { Enlace } from "@/components/enlace";
import { Monto } from "@/components/monto";
import { Seccion } from "@/components/seccion";
import { Seleccion } from "@/components/seleccion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatearMonto } from "@/lib/dinero";
import { fechaCorta, fechaLarga, hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { listarMiembros } from "@/modules/perfil-miembros/miembros";
import { PERIODICIDADES, TIPOS_SERVICIO } from "@/modules/servicios/catalogos";
import { listarServicios, type ServicioListado } from "@/modules/servicios/servicios";
import { COMPARTIDO } from "@/modules/transacciones/catalogos";

export const metadata = { title: "Servicios" };

const ESTADOS: [string, string][] = [
  ["Inactivo", "Dados de baja"],
  ["todos", "Todos"],
];

function Servicio({ s, fecha }: { s: ServicioListado; fecha: string }) {
  return (
    <li>
      <Link href={`/servicios/${s.id}`} className="grid gap-0.5 px-4 py-3 hover:bg-accent/50">
        <span className="flex flex-wrap items-baseline gap-x-3">
          <span className="min-w-0 font-medium break-words">{s.nombre}</span>
          {s.estado === "Inactivo" && <Badge variant="outline">Dado de baja</Badge>}
          {s.proxima && s.proxima < fecha && <Badge variant="destructive">Era para el {fechaCorta(s.proxima)}</Badge>}
          <Monto valor={s.importe} moneda={s.moneda} className="ml-auto font-medium" />
        </span>
        <span className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
          <span className="min-w-0 break-words">{[TIPOS_SERVICIO[s.tipo], s.proveedor, s.deQuien ?? "Compartido"].join(" · ")}</span>
          <span className="ml-auto">
            {[PERIODICIDADES[s.periodicidad], s.proxima && s.proxima >= fecha && (s.proxima === fecha ? "toca hoy" : `el próximo, ${fechaCorta(s.proxima)}`)].filter(Boolean).join(" · ")}
          </span>
        </span>
      </Link>
    </li>
  );
}

/** EP-5 HU-05. */
export default async function PaginaServicios({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { tipo, estado, de } = await searchParams;
  const fecha = hoy();
  const { miembros, servicios, totales, tipoCambio, bajas } = await conPerfil(async (db, p) => ({
    miembros: (await listarMiembros(db, p.id)).filter((m) => m.estado === "Activo"),
    ...(await listarServicios(db, p.id, fecha, { tipo, estado, deQuien: de })),
  }));
  const filtrado = Boolean(tipo || estado || de);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Servicios</h1>
        <Button asChild size="sm">
          <Link href="/servicios/nuevo">Nuevo servicio</Link>
        </Button>
      </div>
      {totales.length > 0 && (
        <Seccion titulo={tipo || de ? "Al mes, de lo que elegiste" : "Al mes"}>
          {totales.map((t) => (
            <p key={t.moneda} className="text-2xl font-semibold">
              <Monto valor={t.mensual} moneda={t.moneda} />
            </p>
          ))}
          <p className="text-sm text-muted-foreground">
            Lo que no se paga cada mes cuenta su promedio mensual.
            {tipoCambio && ` Los dólares se suman a ${formatearMonto(tipoCambio.mxnPorUsd, "MXN")} por dólar, el tipo de cambio del ${fechaLarga(tipoCambio.fecha)}.`}
            {totales.some((t) => t.moneda === "USD") && (
              <>
                {" "}
                Para sumar los dólares, <Enlace href="/cuentas">pon un tipo de cambio</Enlace>.
              </>
            )}
          </p>
        </Seccion>
      )}
      {(servicios.length > 0 || filtrado || bajas > 0) && (
        <form className="flex flex-wrap items-end gap-3">
          <Seleccion id="tipo" etiqueta="Qué es" opciones={Object.entries(TIPOS_SERVICIO)} vacia="Todos" defaultValue={tipo} />
          {miembros.length > 1 && <Seleccion id="de" etiqueta="De quién" opciones={[...miembros.map((m): [string, string] => [m.id, m.nombre]), [COMPARTIDO, "Compartido"]]} vacia="Todo el hogar" defaultValue={de} />}
          <Seleccion id="estado" etiqueta="Estado" opciones={ESTADOS} vacia="Activos" defaultValue={estado} />
          <Button type="submit" variant="outline">
            Filtrar
          </Button>
        </form>
      )}
      {servicios.length > 0 ? (
        <ul aria-label="Tus servicios" className="divide-y overflow-hidden rounded-lg border bg-card">
          {servicios.map((s) => (
            <Servicio key={s.id} s={s} fecha={fecha} />
          ))}
        </ul>
      ) : filtrado ? (
        <p>
          Ningún servicio coincide con esos filtros. <Enlace href="/servicios">Quitar filtros</Enlace>
        </p>
      ) : bajas > 0 ? (
        <p>
          No tienes servicios activos. <Enlace href="/servicios?estado=Inactivo">Ver los dados de baja</Enlace>
        </p>
      ) : (
        <p>Aún no registras servicios. Agrega los que pagas cada cierto tiempo para ver cuánto suman al mes y cuándo toca cada uno.</p>
      )}
    </>
  );
}
