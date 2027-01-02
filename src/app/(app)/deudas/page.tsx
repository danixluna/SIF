import Link from "next/link";
import { Enlace } from "@/components/enlace";
import { FiltroMiembro } from "@/components/filtro-miembro";
import { Monto } from "@/components/monto";
import { Seccion } from "@/components/seccion";
import { Seleccion } from "@/components/seleccion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { esCero, esNegativo, formatearMonto, sinSigno } from "@/lib/dinero";
import { fechaCorta, fechaLarga, hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { PERIODICIDADES, SITUACIONES, TIPOS_DEUDA } from "@/modules/deudas/catalogos";
import { listarDeudas, totalDeudas, type DeudaListada } from "@/modules/deudas/deudas";
import { ponerAlDia } from "@/modules/deudas/estadosCuenta";
import { listarMiembros } from "@/modules/perfil-miembros/miembros";

export const metadata = { title: "Deudas" };

const ESTADOS: [string, string][] = [["Activa", "Activas"], ["Liquidada", "Liquidadas"], ["Archivada", "Archivadas"], ["todas", "Todas"]];

/** Lo que toca pagar, en una línea. */
function queToca(d: DeudaListada): string | null {
  if (d.minimo !== null && !esCero(d.minimo)) {
    const minimo = `Pago mínimo${d.minimoConfirmado ? "" : " estimado"}: ${formatearMonto(d.minimo, d.moneda)}, hasta el ${fechaCorta(d.limite!)}`;
    return d.situacion === "Pendiente" && d.faltaMinimo !== d.minimo ? `${minimo}. Faltan ${formatearMonto(d.faltaMinimo!, d.moneda)}` : minimo;
  }
  if (d.pagoEsperado && !esCero(d.saldo) && !esNegativo(d.saldo)) return `${formatearMonto(d.pagoEsperado, d.moneda)}${d.periodicidad ? ` ${PERIODICIDADES[d.periodicidad].toLowerCase()}` : " cada pago"}`;
  return d.tipo === "TarjetaCredito" && d.proximoPago ? `Próxima fecha de pago: ${fechaCorta(d.proximoPago)}` : null;
}

function Deuda({ d, parte }: { d: DeudaListada; parte: boolean }) {
  const toca = queToca(d);
  return (
    <li className="grid gap-1 p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Enlace href={`/deudas/${d.id}`} className="min-w-0 break-words text-base font-medium">
          {d.nombre}
        </Enlace>
        {d.estado === "Liquidada" && d.tipo !== "TarjetaCredito" && <Badge variant="outline">Liquidada</Badge>}
        {d.estado === "Inactivo" && <Badge variant="outline">Archivada</Badge>}
        {d.situacion && !esCero(d.minimo!) && <Badge variant={d.situacion === "MinimoNoCubierto" ? "destructive" : "secondary"}>{SITUACIONES[d.situacion]}</Badge>}
        <span className="ml-auto font-medium">
          {esNegativo(d.saldo) && <span className="text-sm font-normal text-muted-foreground">A favor </span>}
          <Monto valor={sinSigno(d.saldo)} moneda={d.moneda} />
        </span>
      </div>
      <p className="text-sm text-muted-foreground">
        {[TIPOS_DEUDA[d.tipo], d.contraparte, `${parte ? "su parte; " : ""}${d.titulares.length === 1 ? `debe ${d.titulares[0]!.nombre}` : `deben ${d.titulares.map((t) => `${t.nombre} ${t.porcentaje} %`).join(", ")}`}`].join(" · ")}
      </p>
      {toca && <p className="text-sm">{toca}</p>}
      {d.disponible && <p className="text-sm text-muted-foreground">Crédito disponible: {formatearMonto(d.disponible, d.moneda)}</p>}
    </li>
  );
}

/** EP-4 HU-06 y HU-07: cuánto se debe, a quién y qué toca pagar. */
export default async function PaginaDeudas({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { miembro: pedido, tipo = "", estado = "" } = await searchParams;
  const fecha = hoy();
  const { miembros, miembro, deudas, total } = await conPerfil(async (db, p) => {
    const miembros = (await listarMiembros(db, p.id)).filter((m) => m.estado === "Activo");
    const miembro = miembros.find((m) => m.id === pedido);
    await ponerAlDia(db, p.id, fecha);
    return { miembros, miembro, deudas: await listarDeudas(db, p.id, fecha, { tipo, estado, miembroId: miembro?.id }), total: await totalDeudas(db, p.id, fecha) };
  });
  const filtrado = Boolean(tipo || estado || miembro);
  const hay = total.totales.length > 0;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Deudas</h1>
        <Button asChild size="sm">
          <Link href="/deudas/nueva">Nueva deuda</Link>
        </Button>
      </div>
      {total.totales.map((t) => (
        <Seccion key={t.moneda} titulo={`Se debe en total${total.totales.length > 1 ? ` en ${t.moneda === "MXN" ? "pesos" : "dólares"}` : ""}`}>
          <p className="text-2xl font-semibold">
            <Monto valor={t.hogar} moneda={t.moneda} />
          </p>
          {miembros.length > 1 && (
            <ul className="grid gap-1 text-sm">
              {t.miembros.map((m) => (
                <li key={m.id} className="flex justify-between gap-3">
                  <span className="min-w-0 break-words">{m.nombre}</span>
                  <Monto valor={m.parte} moneda={t.moneda} />
                </li>
              ))}
            </ul>
          )}
          {total.tipoCambio && (
            <p className="text-sm text-muted-foreground">
              Los dólares se suman a {total.tipoCambio.mxnPorUsd.replace(/\.?0+$/, "")} pesos por dólar, el tipo de cambio del {fechaLarga(total.tipoCambio.fecha)}. <Enlace href="/cuentas">Cambiarlo</Enlace>
            </p>
          )}
        </Seccion>
      ))}
      {hay && (
        <div className="grid gap-3">
          <FiltroMiembro ruta="/deudas" todos="Todo el hogar" miembros={miembros} actual={miembro?.id} mas={{ ...(tipo && { tipo }), ...(estado && { estado }) }} />
          <form className="flex flex-wrap items-end gap-3">
            {miembro && <input type="hidden" name="miembro" value={miembro.id} />}
            <Seleccion id="tipo" etiqueta="Tipo" opciones={Object.entries(TIPOS_DEUDA)} vacia="Todos" defaultValue={tipo} />
            <Seleccion id="estado" etiqueta="Estado" opciones={ESTADOS} vacia="Activas y tarjetas" defaultValue={estado} />
            <Button type="submit" variant="outline">
              Filtrar
            </Button>
          </form>
        </div>
      )}
      {deudas.length > 0 ? (
        <ul aria-label="Tus deudas" className="divide-y rounded-lg border bg-card">
          {deudas.map((d) => (
            <Deuda key={d.id} d={d} parte={miembro !== undefined && d.titulares.length > 1} />
          ))}
        </ul>
      ) : hay ? (
        <p>
          {filtrado ? "Ninguna deuda coincide con esos filtros." : "No hay deudas activas."} {filtrado ? <Enlace href="/deudas">Quitar filtros</Enlace> : <Enlace href="/deudas?estado=todas">Ver las liquidadas</Enlace>}
        </p>
      ) : (
        <p>Aún no registras deudas. Empieza por tus tarjetas de crédito: SIF te dice cuánto debes, el pago mínimo y cuándo vence.</p>
      )}
    </>
  );
}
