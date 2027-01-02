import Link from "next/link";
import { Campo } from "@/components/campo";
import { Enlace } from "@/components/enlace";
import { FiltroMiembro } from "@/components/filtro-miembro";
import { Formulario } from "@/components/formulario";
import { Cifras, Monto } from "@/components/monto";
import { Seccion } from "@/components/seccion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { esCero, esNegativo, formatearMonto, sinSigno } from "@/lib/dinero";
import { fechaLarga, hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { listarMiembros } from "@/modules/perfil-miembros/miembros";
import { resumenProductos, type ProductoListado, type Totales } from "@/modules/productos/resumen";
import { listarPorCobrar } from "@/modules/reparto/porCobrar";
import { tipoCambio } from "./acciones";

export const metadata = { title: "Cuentas" };

const TIPOS: Record<ProductoListado["tipo"], string> = { Cuenta: "Cuenta", Apartado: "Apartado", Inversion: "Inversión", Deuda: "Deuda" };

/** Un apartado se ve dentro de su cuenta. */
const RUTAS: Record<ProductoListado["tipo"], string> = { Cuenta: "cuentas", Apartado: "cuentas", Inversion: "inversiones", Deuda: "deudas" };

function cifras(t: Totales): [string, string][] {
  const todas: [string, string, boolean?][] = [
    ["Patrimonio neto", t.patrimonio],
    ["En cuentas", t.liquidez],
    ["Reservado", t.reservado],
    ["Disponible", t.disponible],
    ["Inversiones", t.inversiones, esCero(t.inversiones)],
    ["Deudas", t.deudas, esCero(t.deudas)],
  ];
  return todas.filter(([, , oculta]) => !oculta).map(([nombre, valor]) => [nombre, valor]);
}

function Producto({ producto: p, apartados }: { producto: ProductoListado; apartados: ProductoListado[] }) {
  return (
    <li className="grid gap-2 p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Enlace href={`/${RUTAS[p.tipo]}/${p.id}`} className="min-w-0 break-words text-base font-medium">
          {p.nombre}
        </Enlace>
        {p.estado === "Inactivo" && <Badge variant="outline">Inactiva</Badge>}
        <span className="ml-auto font-medium">
          {p.tipo === "Deuda" && <span className="text-sm font-normal text-muted-foreground">{esNegativo(p.saldo) ? "A favor " : "Se debe "}</span>}
          <Monto valor={p.tipo === "Deuda" ? sinSigno(p.saldo) : p.saldo} moneda={p.moneda} />
        </span>
      </div>
      <p className="text-sm text-muted-foreground">
        {[TIPOS[p.tipo], p.institucion, p.titulares.length === 1 ? p.titulares[0]!.nombre : p.titulares.map((t) => `${t.nombre} ${t.porcentaje} %`).join(", ")].filter(Boolean).join(" · ")}
      </p>
      {apartados.length > 0 && (
        <ul aria-label={`Apartados de ${p.nombre}`} className="grid gap-1 border-l-2 pl-3 text-sm">
          {apartados.map((a) => (
            <li key={a.id} className="flex flex-wrap items-baseline gap-x-3">
              <span className="min-w-0 break-words">{a.nombre}</span>
              {a.estado === "Inactivo" && <Badge variant="outline">Inactivo</Badge>}
              <Monto valor={a.saldo} moneda={a.moneda} className="ml-auto" />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** EP-3 HU-11: todo en un solo lugar, del hogar o con la parte de cada quien. */
export default async function PaginaCuentas({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { miembro: pedido, inactivas } = await searchParams;
  const verInactivas = inactivas === "1";
  const fecha = hoy();
  const { miembros, miembro, resumen, porCobrar } = await conPerfil(async (db, p) => {
    const miembros = (await listarMiembros(db, p.id)).filter((m) => m.estado === "Activo");
    const miembro = miembros.find((m) => m.id === pedido);
    return { miembros, miembro, resumen: await resumenProductos(db, p.id, fecha, miembro?.id), porCobrar: (await listarPorCobrar(db, p.id, fecha, { miembroId: miembro?.id })).totales };
  });
  const { productos, totales, hayDolares, tipoCambio: cambio } = resumen;
  // C5: aparte del patrimonio.
  const deben = porCobrar.filter((t) => !esCero(t.pendiente)).map((t) => formatearMonto(t.pendiente, t.moneda)).join(" y ");
  const visibles = productos.filter((p) => verInactivas || (p.estado !== "Inactivo" && !(p.estado === "Liquidada" && esCero(p.saldo))));
  const inactivos = productos.filter((p) => p.estado === "Inactivo").length;
  const sinInactivas = miembro ? `/cuentas?miembro=${miembro.id}` : "/cuentas";
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Cuentas</h1>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href="/cuentas/nueva">Nueva cuenta</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/inversiones/nueva">Nueva inversión</Link>
          </Button>
          {productos.length > 0 && (
            <Button asChild size="sm">
              <Link href="/movimientos/nuevo">Registrar movimiento</Link>
            </Button>
          )}
        </div>
      </div>
      <FiltroMiembro ruta="/cuentas" todos="Todo el hogar" miembros={miembros} actual={miembro?.id} mas={verInactivas ? { inactivas: "1" } : undefined} />
      {totales.map((t) => (
        <Seccion key={t.moneda} titulo={`${miembro ? `Lo de ${miembro.nombre}` : "Total del hogar"}${totales.length > 1 ? ` en ${t.moneda === "MXN" ? "pesos" : "dólares"}` : ""}`}>
          <Cifras cifras={cifras(t)} moneda={t.moneda} />
          {miembro && <p className="text-sm text-muted-foreground">En lo mancomunado se cuenta solo su parte.</p>}
        </Seccion>
      ))}
      {deben && (
        <p className="text-sm">
          {miembro ? `A ${miembro.nombre} le` : "Te"} deben {deben}, que no se suman a tu patrimonio. <Enlace href="/por-cobrar">Ver por cobrar</Enlace>
        </p>
      )}
      {hayDolares && (
        <Seccion titulo="Tipo de cambio">
          <p className="text-sm">
            {cambio
              ? `Los dólares se suman a ${cambio.mxnPorUsd.replace(/\.?0+$/, "")} pesos por dólar, el tipo de cambio del ${fechaLarga(cambio.fecha)}.`
              : "Captura un tipo de cambio para sumar tus dólares en pesos. Mientras tanto, cada moneda va por separado."}
          </p>
          <Formulario accion={tipoCambio} boton="Guardar tipo de cambio" variante="outline" limpiar>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo id="mxn_por_usd" etiqueta="Pesos por dólar" inputMode="decimal" autoComplete="off" required />
              <Campo id="fecha_cambio" etiqueta="Del día" type="date" defaultValue={fecha} max={fecha} required />
            </div>
          </Formulario>
        </Seccion>
      )}
      {visibles.length > 0 ? (
        <ul aria-label="Tus cuentas" className="divide-y rounded-lg border bg-card">
          {visibles
            .filter((p) => !p.cuentaPadreId)
            .map((p) => (
              <Producto key={p.id} producto={p} apartados={visibles.filter((a) => a.cuentaPadreId === p.id)} />
            ))}
        </ul>
      ) : (
        <p>{miembro ? `${miembro.nombre} no tiene cuentas activas.` : "Empieza por registrar dónde está tu dinero: el banco, una billetera digital o el efectivo."}</p>
      )}
      {(inactivos > 0 || verInactivas) && (
        <Enlace href={verInactivas ? sinInactivas : `${sinInactivas}${miembro ? "&" : "?"}inactivas=1`}>{verInactivas ? "Ocultar inactivas" : `Incluir inactivas (${inactivos})`}</Enlace>
      )}
    </>
  );
}
