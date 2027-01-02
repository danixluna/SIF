import Link from "next/link";
import { Campo } from "@/components/campo";
import { Enlace } from "@/components/enlace";
import { FiltroMiembro } from "@/components/filtro-miembro";
import { Paginas } from "@/components/paginas";
import { Seleccion } from "@/components/seleccion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatearMonto } from "@/lib/dinero";
import { fechaCorta, fechaLarga, hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { opcionesEtiqueta } from "@/modules/etiquetas/etiquetas";
import { listarMiembros } from "@/modules/perfil-miembros/miembros";
import { listarTarjetas } from "@/modules/tarjetas/tarjetas";
import { AMBITOS, ESTADOS, opciones, TIPOS, VINCULOS } from "@/modules/transacciones/catalogos";
import { listarMovimientos, nombreTarjeta, opcionesCategoria, opcionesProducto, POR_PAGINA, type MovimientoListado } from "@/modules/transacciones/consultas";
import { Importe, llegada, marcaCorreccion, tituloMovimiento } from "./importe";

export const metadata = { title: "Movimientos" };

const FILTROS = ["desde", "hasta", "tipo", "cuenta", "categoria", "tarjeta", "ambito", "vinculo", "etiqueta", "estado"] as const;

/** Cuántos de lo que viene se ven de una vez. */
const PLANEADOS = 5;

function Movimiento({ m, suParte, para, atrasado }: { m: MovimientoListado; suParte: boolean; /** En lo que viene, para cuándo es. */ para?: string; atrasado?: boolean }) {
  const titulo = tituloMovimiento(m);
  const marca = marcaCorreccion(m);
  const ajeno = suParte && m.parte !== null;
  return (
    <li>
      <Link href={`/movimientos/${m.id}`} className="grid gap-0.5 px-4 py-3 hover:bg-accent/50">
        <span className="flex flex-wrap items-baseline gap-x-3">
          <span className="min-w-0 font-medium break-words">{titulo}</span>
          {para && <Badge variant={atrasado ? "destructive" : "secondary"}>{para}</Badge>}
          {m.estado !== "Confirmada" && !para && <Badge variant="outline">{ESTADOS[m.estado]}</Badge>}
          {marca && <Badge variant="outline">{marca}</Badge>}
          <Importe movimiento={m} valor={ajeno ? m.parte! : m.monto} className="ml-auto font-medium" />
        </span>
        <span className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
          <span className="min-w-0 break-words">
            {[
              m.categoria !== titulo && m.categoria,
              (m.tipo === "Gasto" || m.tipo === "Ingreso") && (m.origen ?? m.destino),
              m.ambito === "Compartido" ? "Compartido" : m.responsable && `De ${m.responsable}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <span className="ml-auto">
            {[ajeno && m.parte !== m.monto && `de ${formatearMonto(m.monto, m.moneda)} en total`, llegada(m) && `llegaron ${llegada(m)}`, m.porCobrar && `${formatearMonto(m.porCobrar, m.moneda)} son de terceros`].filter(Boolean).join(" · ")}
          </span>
        </span>
        {m.notas && <span className="truncate text-sm text-muted-foreground">{m.notas}</span>}
      </Link>
    </li>
  );
}

/** EP-10 HU-08. */
export default async function PaginaMovimientos({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const consulta = await searchParams;
  const filtros = Object.fromEntries(FILTROS.flatMap((f) => (consulta[f] ? [[f, consulta[f]]] : []))) as Partial<Record<(typeof FILTROS)[number], string>>;
  const pagina = /^[1-9]\d{0,5}$/.test(consulta.pagina ?? "") ? Number(consulta.pagina) : 1;
  const correcciones = consulta.correcciones === "1";
  const limpia = Object.keys(filtros).every((f) => f === "cuenta");
  const { miembros, miembro, filas, total, ocultos, productos, categorias, tarjetas, etiquetas, planeados } = await conPerfil(async (db, p) => {
    const miembros = (await listarMiembros(db, p.id)).filter((m) => m.estado === "Activo");
    const miembro = miembros.find((m) => m.id === consulta.miembro);
    const { cuenta, ...otros } = filtros;
    return {
      miembros,
      miembro,
      // Sin buscar nada, lo planeado va aparte, primero lo más próximo.
      ...(await listarMovimientos(db, p.id, { ...otros, producto: cuenta, miembro: miembro?.id, correcciones, pagina, sinPlaneados: limpia })),
      planeados: limpia && pagina === 1 ? await listarMovimientos(db, p.id, { producto: cuenta, miembro: miembro?.id, estado: "Planeada", ascendente: true }) : null,
      etiquetas: await opcionesEtiqueta(db, p.id),
      productos: await opcionesProducto(db, p.id),
      categorias: await opcionesCategoria(db, p.id),
      tarjetas: await listarTarjetas(db, p.id),
    };
  });
  // RT-06: con una persona elegida se ve su parte, o el total si se pide.
  const suParte = miembro !== undefined && consulta.ver !== "total";
  const irA = (cambios: Record<string, string>) => {
    const q = new URLSearchParams({ ...filtros, ...(miembro && { miembro: miembro.id }), ...(miembro && !suParte && { ver: "total" }), ...(correcciones && { correcciones: "1" }), ...cambios });
    for (const [k, v] of [...q]) if (!v) q.delete(k);
    return q.size > 0 ? `/movimientos?${q}` : "/movimientos";
  };
  const activos = Object.keys(filtros).length;
  const fechaHoy = hoy();
  const dias = [...new Set(filas.map((m) => m.fecha))];
  const con = (valor: string | undefined) => ({ vacia: "Todas", defaultValue: valor ?? "" });
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Movimientos</h1>
        <Button asChild size="sm">
          <Link href={filtros.cuenta ? `/movimientos/nuevo?cuenta=${encodeURIComponent(filtros.cuenta)}` : "/movimientos/nuevo"}>Registrar movimiento</Link>
        </Button>
      </div>
      <div className="grid gap-3">
        <FiltroMiembro ruta="/movimientos" todos="Todo el hogar" miembros={miembros} actual={miembro?.id} mas={{ ...filtros, ...(correcciones && { correcciones: "1" }) }} />
        {miembro && (
          <p className="text-sm text-muted-foreground">
            {suParte ? `Cada monto es la parte de ${miembro.nombre}. ` : "Cada monto es el total del movimiento. "}
            <Enlace href={irA({ ver: suParte ? "total" : "" })}>{suParte ? "Ver el total" : `Ver la parte de ${miembro.nombre}`}</Enlace>
          </p>
        )}
        <details className="rounded-lg border bg-card px-4" open={activos > 0}>
          <summary className="cursor-pointer py-2.5 text-sm font-medium">{activos > 0 ? `Filtros (${activos})` : "Filtrar"}</summary>
          <form key={irA({})} action="/movimientos" role="search" className="grid gap-4 border-t py-4 sm:grid-cols-2">
            {miembro && <input type="hidden" name="miembro" value={miembro.id} />}
            {miembro && !suParte && <input type="hidden" name="ver" value="total" />}
            {correcciones && <input type="hidden" name="correcciones" value="1" />}
            <Campo id="desde" etiqueta="Desde" type="date" defaultValue={filtros.desde} />
            <Campo id="hasta" etiqueta="Hasta" type="date" defaultValue={filtros.hasta} />
            <Seleccion id="cuenta" etiqueta="Cuenta" ayuda="Incluye sus apartados." opciones={productos.map((p) => [p.id, p.activo ? p.nombre : `${p.nombre} (inactiva)`])} {...con(filtros.cuenta)} />
            <Seleccion id="categoria" etiqueta="Categoría" ayuda="Incluye sus subcategorías." opciones={categorias.map((c) => [c.id, c.nombre])} {...con(filtros.categoria)} />
            <Seleccion id="tipo" etiqueta="Tipo" opciones={opciones(TIPOS)} {...con(filtros.tipo)} vacia="Todos" />
            {tarjetas.length > 0 && <Seleccion id="tarjeta" etiqueta="Tarjeta" opciones={tarjetas.map((t) => [t.id, nombreTarjeta(t)])} {...con(filtros.tarjeta)} />}
            <Seleccion id="ambito" etiqueta="De quién es" opciones={opciones(AMBITOS)} {...con(filtros.ambito)} vacia="De una persona o compartido" />
            <Seleccion id="vinculo" etiqueta="Ligado a" opciones={opciones(VINCULOS)} {...con(filtros.vinculo)} vacia="Cualquier cosa o nada" />
            {etiquetas.length > 0 && <Seleccion id="etiqueta" etiqueta="Etiqueta" opciones={etiquetas.map((e) => [e.id, e.nombre])} {...con(filtros.etiqueta)} />}
            <Seleccion id="estado" etiqueta="Estado" opciones={opciones(ESTADOS)} {...con(filtros.estado)} vacia="Todos" />
            <div className="flex items-center gap-4 sm:col-span-2">
              <Button type="submit" variant="outline">
                Aplicar
              </Button>
              {activos > 0 && <Enlace href={irA(Object.fromEntries(FILTROS.map((f) => [f, ""])))}>Quitar filtros</Enlace>}
            </div>
          </form>
        </details>
        {(ocultos > 0 || correcciones) && (
          <Enlace href={irA({ correcciones: correcciones ? "" : "1" })} className="w-fit">
            {correcciones ? "Ocultar correcciones" : `Mostrar correcciones (${ocultos})`}
          </Enlace>
        )}
      </div>
      {planeados && planeados.filas.length > 0 && (
        <section className="grid gap-2">
          <h2 className="text-sm font-semibold">Por venir</h2>
          <ul aria-label="Por venir" className="divide-y overflow-hidden rounded-lg border bg-card">
            {planeados.filas.slice(0, PLANEADOS).map((m) => (
              <Movimiento key={m.id} m={m} suParte={suParte} para={m.fecha < fechaHoy ? `Era para el ${fechaCorta(m.fecha)}` : m.fecha === fechaHoy ? "Hoy" : fechaCorta(m.fecha)} atrasado={m.fecha < fechaHoy} />
            ))}
          </ul>
          {planeados.total > PLANEADOS && <Enlace href={irA({ estado: "Planeada" })}>Ver los {planeados.total}</Enlace>}
        </section>
      )}
      {filas.length > 0 ? (
        <div className="grid gap-5">
          <p className="text-sm text-muted-foreground">{total === 1 ? "1 movimiento" : `${total.toLocaleString("es-MX")} movimientos`}</p>
          {dias.map((fecha) => (
            <section key={fecha} className="grid gap-2">
              <h2 className="text-sm font-semibold">{fechaLarga(fecha)}</h2>
              <ul className="divide-y overflow-hidden rounded-lg border bg-card">
                {filas
                  .filter((m) => m.fecha === fecha)
                  .map((m) => (
                    <Movimiento key={m.id} m={m} suParte={suParte} />
                  ))}
              </ul>
            </section>
          ))}
          <Paginas pagina={pagina} total={total} porPagina={POR_PAGINA} irA={(n) => irA({ pagina: String(n) })} />
        </div>
      ) : planeados && planeados.filas.length > 0 && activos === 0 ? null : (
        <p>{activos > 0 || miembro || pagina > 1 || ocultos > 0 ? "Ningún movimiento coincide." : "Aún no hay movimientos. Registra tu primer gasto o ingreso."}</p>
      )}
    </>
  );
}
