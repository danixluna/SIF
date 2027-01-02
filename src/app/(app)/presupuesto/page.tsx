import Link from "next/link";
import { Barra } from "@/components/barra";
import { Enlace } from "@/components/enlace";
import { FiltroMiembro } from "@/components/filtro-miembro";
import { Formulario } from "@/components/formulario";
import { Monto } from "@/components/monto";
import { Seccion } from "@/components/seccion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { esCero, esNegativo, formatearMonto, restarMontos, sinSigno } from "@/lib/dinero";
import { fechaCorta, hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { listarMiembros } from "@/modules/perfil-miembros/miembros";
import { esPeriodo, grupoDe, GRUPOS, nombreMes, soloMes, sumarMeses, type Grupo } from "@/modules/presupuesto/catalogos";
import { movimientosDelPlan, presupuestoAnterior, verPresupuesto, type ConceptoVisto, type Cuenta, type MovimientoDelPlan } from "@/modules/presupuesto/presupuestos";
import { PERIODICIDADES } from "@/modules/servicios/catalogos";
import { agregarLosServicios, crear, generar, reabrir } from "./acciones";

export const metadata = { title: "Presupuesto" };

const mayuscula = (t: string) => t.replace(/^./, (x) => x.toUpperCase());
const pesos = (m: string) => formatearMonto(m, "MXN");

/** Lo que falta o lo que se pasó, en palabras. Solo un gasto de más es mala noticia. */
function diferencia(grupo: Grupo, c: { esperado: string; real: string }) {
  const falta = restarMontos(c.esperado, [c.real]);
  if (esCero(falta)) return { texto: "Justo lo planeado", excedido: false };
  if (esNegativo(falta)) return { texto: grupo === "Gasto" ? `Te pasaste ${pesos(sinSigno(falta))}` : `${pesos(sinSigno(falta))} más de lo planeado`, excedido: grupo === "Gasto" };
  return { texto: `${grupo === "Gasto" ? "Quedan" : "Faltan"} ${pesos(falta)}`, excedido: false };
}

function Concepto({ c, grupo }: { c: ConceptoVisto; grupo: Grupo }) {
  const d = diferencia(grupo, c);
  return (
    <li>
      <Link href={`/presupuesto/conceptos/${c.id}`} className="grid gap-1.5 px-4 py-3 hover:bg-accent/50">
        <span className="flex flex-wrap items-baseline gap-x-3">
          <span className="min-w-0 font-medium break-words">{c.nombre}</span>
          {!c.activo && <Badge variant="outline">Fuera del plan</Badge>}
          {(c.montoHoy || c.distintos > 0) && <Badge variant="secondary">Por actualizar</Badge>}
          <span className="ml-auto text-sm">
            <Monto valor={c.real} moneda="MXN" className="text-base font-medium" />
            {c.activo && <span className="text-muted-foreground"> de {pesos(c.esperado)}</span>}
          </span>
        </span>
        {c.activo && <Barra va={c.real} total={c.esperado} excedido={d.excedido} />}
        <span className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
          <span className="min-w-0 break-words">{[c.deQuien ?? "Del hogar", PERIODICIDADES[c.periodicidad as keyof typeof PERIODICIDADES], c.veces > 1 && `${c.veces} veces este mes`].filter(Boolean).join(" · ")}</span>
          {c.activo && <span className={d.excedido ? "ml-auto font-medium text-destructive" : "ml-auto"}>{d.texto}</span>}
        </span>
      </Link>
    </li>
  );
}

const FUERA: Record<Grupo, string> = {
  Gasto: "Gastos que no están en ningún renglón",
  Ingreso: "Ingresos que no están en ningún renglón",
  Deuda: "Pagos que no están en ningún renglón",
  Ahorro: "Ahorro que no está en ningún renglón",
};

function Fuera({ grupo, cuenta, movimientos }: { grupo: Grupo; cuenta: Cuenta; movimientos: MovimientoDelPlan[] }) {
  return (
    <details className="border-t px-4 py-3">
      <summary className="cursor-pointer text-sm">
        {FUERA[grupo]}: <Monto valor={cuenta.fuera} moneda="MXN" />
      </summary>
      <ul aria-label={FUERA[grupo]} className="divide-y pt-2">
        {movimientos.map((m) => (
          <li key={m.id} className="flex flex-wrap items-baseline gap-x-3 py-2 text-sm">
            <Enlace href={`/movimientos/${m.id}`}>{m.nombre || "Movimiento"}</Enlace>
            <span className="text-muted-foreground">{fechaCorta(m.fecha)}</span>
            <Monto valor={m.monto} moneda={m.moneda} className="ml-auto" />
          </li>
        ))}
      </ul>
      <p className="pt-2 text-xs text-muted-foreground">Cuentan en lo disponible. Para ponerlos en un renglón, ábrelos y elígelo en “Clasificación y notas”.</p>
    </details>
  );
}

/** EP-9 HU-01, HU-05, HU-06 y HU-08. */
export default async function PaginaPresupuesto({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const consulta = await searchParams;
  const fecha = hoy();
  const periodo = esPeriodo(consulta.mes) ? consulta.mes : fecha.slice(0, 7);
  const { miembros, miembro, p, anterior, fuera } = await conPerfil(async (db, perfil) => {
    const miembros = (await listarMiembros(db, perfil.id)).filter((m) => m.estado === "Activo");
    const miembro = miembros.find((m) => m.id === consulta.miembro);
    const p = await verPresupuesto(db, perfil.id, periodo, fecha, miembro?.id);
    const fuera: Partial<Record<Grupo, MovimientoDelPlan[]>> = {};
    if (p) for (const g of Object.keys(GRUPOS) as Grupo[]) fuera[g] = await movimientosDelPlan(db, perfil.id, p.id, { fuera: g }, miembro?.id);
    return { miembros, miembro, p, fuera, anterior: p ? null : await presupuestoAnterior(db, perfil.id, periodo) };
  });
  const irA = (n: number) => `/presupuesto?${new URLSearchParams({ mes: sumarMeses(periodo, n), ...(miembro && { miembro: miembro.id }) })}`;
  const abierto = p?.estado === "Abierto";
  const activos = p?.conceptos.filter((c) => c.activo) ?? [];
  const grupos = p ? (Object.keys(GRUPOS) as Grupo[]).filter((g) => p.conceptos.some((c) => grupoDe(c.tipo) === g) || (fuera[g]?.length ?? 0) > 0) : [];
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Presupuesto</h1>
        {abierto && (
          <Button asChild size="sm">
            <Link href={`/presupuesto/nuevo?mes=${periodo}`}>Agregar al presupuesto</Link>
          </Button>
        )}
      </div>
      {esPeriodo(consulta.cerrado) && (
        <p role="status" className="rounded-md border border-primary/30 bg-accent/50 px-3 py-2 text-sm">
          Listo. {mayuscula(nombreMes(consulta.cerrado))} quedó cerrado.
        </p>
      )}
      <div className="grid gap-3">
        <nav aria-label="Mes" className="flex items-center justify-between gap-2">
          <Enlace href={irA(-1)}>{mayuscula(soloMes(sumarMeses(periodo, -1)))}</Enlace>
          <span className="flex flex-wrap items-center justify-center gap-2">
            <h2 className="text-lg font-semibold">{mayuscula(nombreMes(periodo))}</h2>
            {p?.estado === "Cerrado" && <Badge variant="secondary">Cerrado</Badge>}
          </span>
          <Enlace href={irA(1)}>{mayuscula(soloMes(sumarMeses(periodo, 1)))}</Enlace>
        </nav>
        <FiltroMiembro ruta="/presupuesto" todos="Todo el hogar" miembros={miembros} actual={miembro?.id} mas={{ mes: periodo }} />
        {miembro && p && <p className="text-sm text-muted-foreground">Lo de {miembro.nombre} y su parte de lo del hogar.</p>}
      </div>
      {!p ? (
        <div className="grid gap-4">
          <p>{anterior ? `Aún no planeas ${nombreMes(periodo)}.` : "Aún no planeas este mes. Pon lo que esperas recibir, gastar, pagar y ahorrar, y SIF lo compara con lo que va pasando."}</p>
          <div className="flex flex-wrap gap-3">
            {anterior && <Formulario accion={crear.bind(null, periodo, true)} boton={`Copiar el de ${nombreMes(anterior)}`} />}
            <Formulario accion={crear.bind(null, periodo, false)} boton={anterior ? "Empezar vacío" : "Crear presupuesto"} variante={anterior ? "outline" : "default"} />
          </div>
        </div>
      ) : (
        <>
          {p.porCerrar && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-primary/30 bg-accent/50 px-3 py-2 text-sm">
              <p className="min-w-0">{mayuscula(soloMes(periodo))} ya terminó. Ciérralo para que sus números queden fijos.</p>
              <Button asChild size="sm" variant="outline">
                <Link href={`/presupuesto/cerrar?mes=${periodo}`}>Cerrar {soloMes(periodo)}</Link>
              </Button>
            </div>
          )}
          <Seccion titulo={miembro ? `Lo disponible de ${miembro.nombre}` : "Lo disponible"}>
            <p className="text-3xl font-semibold">
              <Monto valor={p.disponible.esperado} moneda="MXN" />
            </p>
            <p className="text-sm text-muted-foreground">
              {esNegativo(p.disponible.esperado) ? "Planeaste más de lo que esperas recibir." : "Es lo que te quedaría si todo sale como lo planeaste."} Hasta ahora vas en {pesos(p.disponible.real)}.
            </p>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-muted-foreground">
                  <th scope="col" className="pb-1 text-left font-normal">
                    <span className="sr-only">Grupo</span>
                  </th>
                  <th scope="col" className="pb-1 text-right font-normal">Planeado</th>
                  <th scope="col" className="pb-1 text-right font-normal">Va</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {(Object.keys(GRUPOS) as Grupo[]).map((g) => (
                  <tr key={g}>
                    <th scope="row" className="py-1.5 text-left font-normal">{GRUPOS[g].nombre}</th>
                    <td className="py-1.5 pl-2 text-right"><Monto valor={p.cuentas[g].esperado} moneda="MXN" /></td>
                    <td className="py-1.5 pl-2 text-right"><Monto valor={p.cuentas[g].real} moneda="MXN" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {p.sinCambio > 0 && (
              <p className="text-sm">
                {p.sinCambio === 1 ? "Falta sumar un movimiento" : `Falta sumar ${p.sinCambio} movimientos`} en dólares: <Enlace href="/cuentas">pon un tipo de cambio</Enlace>.
              </p>
            )}
          </Seccion>
          {abierto && (p.serviciosFuera.length > 0 || activos.length > 0) && (
            <div className="grid gap-3 sm:grid-cols-2">
              {p.serviciosFuera.length > 0 && (
                <div className="grid content-start gap-2 rounded-lg border px-4 py-3">
                  <p className="text-sm">
                    {p.serviciosFuera.length === 1 ? "Un servicio toca este mes y no está en el plan: " : `${p.serviciosFuera.length} servicios tocan este mes y no están en el plan: `}
                    {p.serviciosFuera.map((s) => s.nombre).join(", ")}.
                  </p>
                  <Formulario accion={agregarLosServicios.bind(null, p.id)} boton={p.serviciosFuera.length === 1 ? "Agregarlo" : "Agregarlos todos"} variante="outline" />
                </div>
              )}
              {activos.length > 0 && periodo >= fecha.slice(0, 7) && (
                <div className="grid content-start gap-2 rounded-lg border px-4 py-3">
                  <p className="text-sm">Anota en Movimientos lo que falta del mes, para confirmarlo cuando pase. No cambia tus saldos ni repite lo que ya anotaste.</p>
                  <Formulario accion={generar.bind(null, p.id, undefined)} boton="Anotar lo que viene" variante="outline" />
                </div>
              )}
            </div>
          )}
          {p.conceptos.length === 0 && <p>{abierto ? "Este mes aún no tiene renglones. Empieza por lo que esperas recibir." : "Este mes se cerró sin renglones."}</p>}
          {grupos.map((g) => (
            <section key={g} className="grid gap-2">
              <h2 className="text-sm font-semibold">{GRUPOS[g].nombre}</h2>
              <div className="overflow-hidden rounded-lg border bg-card">
                <ul aria-label={GRUPOS[g].nombre} className="divide-y">
                  {p.conceptos
                    .filter((c) => grupoDe(c.tipo) === g)
                    .map((c) => (
                      <Concepto key={c.id} c={c} grupo={g} />
                    ))}
                </ul>
                {fuera[g]!.length > 0 && <Fuera grupo={g} cuenta={p.cuentas[g]} movimientos={fuera[g]!} />}
              </div>
            </section>
          ))}
          {!abierto && (
            <div className="grid gap-2">
              <p className="text-sm text-muted-foreground">{p.reabrible ? "Está cerrado y no cambia. Si faltó algo, puedes reabrirlo." : "Está cerrado y no cambia: ya cerraste un mes posterior."}</p>
              {p.reabrible && <Formulario accion={reabrir.bind(null, p.id, periodo)} boton={`Reabrir ${soloMes(periodo)}`} variante="outline" />}
            </div>
          )}
        </>
      )}
    </>
  );
}
