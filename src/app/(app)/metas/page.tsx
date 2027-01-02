import Link from "next/link";
import { Barra } from "@/components/barra";
import { Enlace } from "@/components/enlace";
import { Monto } from "@/components/monto";
import { Seleccion } from "@/components/seleccion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { esCero, formatearMonto, sinCeros } from "@/lib/dinero";
import { fechaCorta, hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { ESTADOS_META, PRIORIDADES } from "@/modules/metas/catalogos";
import { listarMetas, type MetaListada } from "@/modules/metas/metas";
import { listarMiembros } from "@/modules/perfil-miembros/miembros";
import { COMPARTIDO } from "@/modules/transacciones/catalogos";

export const metadata = { title: "Metas" };

function Meta({ m, fecha }: { m: MetaListada; fecha: string }) {
  const vencida = m.fechaObjetivo && m.fechaObjetivo < fecha && !esCero(m.faltante) && m.estado === "Activa";
  return (
    <li>
      <Link href={`/metas/${m.id}`} className="grid gap-1.5 px-4 py-3 hover:bg-accent/50">
        <span className="flex flex-wrap items-baseline gap-x-3">
          <span className="min-w-0 font-medium break-words">{m.nombre}</span>
          {m.estado !== "Activa" && <Badge variant="outline">{ESTADOS_META[m.estado]}</Badge>}
          {m.alcanzada && <Badge>¡Lo lograste!</Badge>}
          <span className="ml-auto text-sm">
            <Monto valor={m.acumulado} moneda={m.moneda} className="text-base font-medium" />
            <span className="text-muted-foreground"> de {formatearMonto(m.objetivo, m.moneda)}</span>
          </span>
        </span>
        <Barra va={m.acumulado} total={m.objetivo} />
        <span className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
          <span className="min-w-0 break-words">{[`Prioridad ${PRIORIDADES[m.prioridad].toLowerCase()}`, m.deQuien ?? "Del hogar", m.fechaObjetivo && `${vencida ? "era para el" : "para el"} ${fechaCorta(m.fechaObjetivo)}`].filter(Boolean).join(" · ")}</span>
          <span className="ml-auto">{sinCeros(m.avance)} %</span>
        </span>
      </Link>
    </li>
  );
}

/** EP-8 HU-08. */
export default async function PaginaMetas({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { estado, prioridad, de } = await searchParams;
  const { miembros, metas, total } = await conPerfil(async (db, p) => ({
    miembros: (await listarMiembros(db, p.id)).filter((m) => m.estado === "Activo"),
    ...(await listarMetas(db, p.id, { estado, prioridad, deQuien: de })),
  }));
  const filtrado = Boolean(estado || prioridad || de);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Metas</h1>
        <Button asChild size="sm">
          <Link href="/metas/nueva">Nueva meta</Link>
        </Button>
      </div>
      {total > 0 && (
        <form className="flex flex-wrap items-end gap-3">
          <Seleccion id="estado" etiqueta="Estado" opciones={[...Object.entries(ESTADOS_META), ["todas", "Todas"]]} vacia="En curso" defaultValue={estado} />
          <Seleccion id="prioridad" etiqueta="Prioridad" opciones={Object.entries(PRIORIDADES)} vacia="Cualquiera" defaultValue={prioridad} />
          {miembros.length > 1 && <Seleccion id="de" etiqueta="De quién" opciones={[...miembros.map((m): [string, string] => [m.id, m.nombre]), [COMPARTIDO, "Del hogar"]]} vacia="De todos" defaultValue={de} />}
          <Button type="submit" variant="outline">
            Filtrar
          </Button>
        </form>
      )}
      {metas.length > 0 ? (
        <ul aria-label="Tus metas" className="divide-y overflow-hidden rounded-lg border bg-card">
          {metas.map((m) => (
            <Meta key={m.id} m={m} fecha={hoy()} />
          ))}
        </ul>
      ) : filtrado ? (
        <p>
          Ninguna meta coincide con esos filtros. <Enlace href="/metas">Quitar filtros</Enlace>
        </p>
      ) : total > 0 ? (
        <p>
          No tienes metas en curso. <Enlace href="/metas?estado=todas">Ver todas</Enlace>
        </p>
      ) : (
        <p>Aún no tienes metas. Pon algo para lo que quieras juntar dinero y ve cuánto llevas.</p>
      )}
    </>
  );
}
