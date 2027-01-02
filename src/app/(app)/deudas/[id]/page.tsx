import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Campo } from "@/components/campo";
import { Casilla } from "@/components/casilla";
import { Datos } from "@/components/datos";
import { Enlace } from "@/components/enlace";
import { Formulario } from "@/components/formulario";
import { Cifras, Monto } from "@/components/monto";
import { Seccion } from "@/components/seccion";
import { Seleccion } from "@/components/seleccion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { esCero, esNegativo, formatearMonto, paraCampo, restarMontos, sinSigno, type Moneda } from "@/lib/dinero";
import { esFecha, fechaCorta, fechaLarga, hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { PERIODICIDADES, SITUACIONES, TIPOS_DEUDA } from "@/modules/deudas/catalogos";
import { detalleDeuda, type MovimientoDeuda } from "@/modules/deudas/deudas";
import { estadosDeCuenta, ponerAlDia, type EstadoCuenta } from "@/modules/deudas/estadosCuenta";
import { listarMiembros } from "@/modules/perfil-miembros/miembros";
import { listarTarjetas, MODALIDADES, TIPOS_TARJETA } from "@/modules/tarjetas/tarjetas";
import { COMPARTIDO } from "@/modules/transacciones/catalogos";
import { cuadrar } from "../../cuentas/acciones";
import { cargo, confirmar } from "../acciones";

export const metadata = { title: "Deuda" };

const A_LA_VISTA = 10;

/** EP-4 HU-10: si lo del banco no coincide con SIF, o si algo cambió después de confirmar. */
function Diferencia({ e, moneda }: { e: EstadoCuenta; moneda: Moneda }) {
  if (e.estado !== "Confirmado") return null;
  const contra = e.saldoBanco ?? e.saldo;
  const diferencia = restarMontos(contra, [e.saldoHoy]);
  if (esCero(diferencia)) return null;
  const cuanto = formatearMonto(sinSigno(diferencia), moneda);
  return (
    <p className="rounded-md border border-primary/30 bg-accent/50 px-3 py-2 text-sm">
      {e.saldoBanco ? (
        <>
          El banco dice {cuanto} {esNegativo(diferencia) ? "menos" : "más"} que SIF en ese corte. Busca si falta registrar algo o{" "}
          <Enlace href={`/deudas/${e.deudaId}?cuadrar=${e.corte}&saldo=${paraCampo(e.saldoBanco)}#cuadrar`}>cuadra la deuda con ese saldo</Enlace>.
        </>
      ) : (
        `Después de confirmarlo cambiaron movimientos de ese periodo: hoy el saldo al corte sería de ${formatearMonto(e.saldoHoy, moneda)}. Lo que confirmaste no cambió.`
      )}
    </p>
  );
}

function UltimoEstado({ e, moneda }: { e: EstadoCuenta; moneda: Moneda }) {
  const confirmado = e.estado === "Confirmado";
  return (
    <Seccion titulo={`Estado de cuenta del ${fechaLarga(e.corte)}`} id="estado">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Badge variant={e.situacion === "MinimoNoCubierto" ? "destructive" : "secondary"}>{SITUACIONES[e.situacion]}</Badge>
        <span className="text-sm">
          Paga a más tardar el <strong className="font-semibold">{fechaLarga(e.limite)}</strong>
        </span>
      </div>
      <Cifras
        moneda={moneda}
        cifras={[
          [`Pago mínimo ${confirmado ? "confirmado" : "estimado"}`, e.minimo],
          ...(e.sinIntereses ? [["Para no generar intereses", e.sinIntereses] as [string, string]] : []),
          ["Pagado en el periodo", e.pagado],
          ["Falta para el mínimo", e.faltaMinimo],
          ["Saldo al corte", e.saldo],
          ...(esCero(e.intereses) ? [] : [["Intereses del periodo", e.intereses] as [string, string]]),
        ]}
      />
      <Diferencia e={e} moneda={moneda} />
      <details className="group" open={!confirmado}>
        <summary className="w-fit cursor-pointer text-sm text-primary underline-offset-4 hover:underline">{confirmado ? "Corregir lo que dice el banco" : "Confirmar con lo que dice el banco"}</summary>
        <div className="grid gap-4 pt-4">
          {!confirmado && <p className="text-sm text-muted-foreground">El mínimo es un cálculo de SIF con la regla de Banco de México. El que vale es el de tu estado de cuenta: cópialo aquí cuando lo tengas.</p>}
          <Formulario accion={confirmar.bind(null, e.id)} boton={confirmado ? "Guardar" : "Confirmar"} variante="outline">
            <div className="grid gap-4 sm:grid-cols-3">
              <Campo id="minimo" etiqueta="Pago mínimo" inputMode="decimal" autoComplete="off" defaultValue={confirmado ? paraCampo(e.minimo) : undefined} required />
              <Campo id="sin_intereses" etiqueta="Para no generar intereses (opcional)" inputMode="decimal" autoComplete="off" defaultValue={e.sinIntereses ? paraCampo(e.sinIntereses) : undefined} />
              <Campo id="saldo_banco" etiqueta="Saldo al corte (opcional)" inputMode="decimal" autoComplete="off" defaultValue={e.saldoBanco ? paraCampo(e.saldoBanco) : undefined} />
            </div>
          </Formulario>
        </div>
      </details>
    </Seccion>
  );
}

function Historial({ titulo, vacio, filas, moneda, ruta }: { titulo: string; vacio: string; filas: MovimientoDeuda[]; moneda: Moneda; ruta: string }) {
  return (
    <Seccion titulo={titulo} accion={filas.length > A_LA_VISTA && <Enlace href={ruta}>Ver todos</Enlace>}>
      {filas.length > 0 ? (
        <ul className="grid gap-2 text-sm">
          {filas.slice(0, A_LA_VISTA).map((m) => (
            <li key={m.id} className="flex flex-wrap items-baseline gap-x-3">
              <Enlace href={`/movimientos/${m.id}`}>{fechaCorta(m.fecha)}</Enlace>
              <span className="min-w-0 break-words text-muted-foreground">{[m.detalle, m.soloReferencia && "ya estaba en el saldo inicial"].filter(Boolean).join(", ")}</span>
              <Monto valor={m.monto} moneda={moneda} className="ml-auto" />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{vacio}</p>
      )}
    </Seccion>
  );
}

/** EP-4 HU-03, HU-05 y HU-08 a HU-10. */
export default async function PaginaDeuda({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const { cuadrar: pedida, saldo: saldoCuadre } = await searchParams;
  const fechaCuadre = pedida && esFecha(pedida) ? pedida : undefined;
  const fecha = hoy();
  const datos = await conPerfil(async (db, p) => {
    await ponerAlDia(db, p.id, fecha);
    const detalle = await detalleDeuda(db, p.id, id, fecha);
    return (
      detalle && {
        ...detalle,
        estados: await estadosDeCuenta(db, p.id, id, fecha),
        tarjetas: (await listarTarjetas(db, p.id, { productoId: id })).filter((t) => t.estado === "Activo"),
        miembros: (await listarMiembros(db, p.id)).filter((m) => m.estado === "Activo"),
      }
    );
  });
  if (!datos) notFound();
  const { deuda: d, moneda, titulares, tarjetas, estados, miembros } = datos;
  const esTarjeta = d.tipo === "TarjetaCredito";
  const aFavor = esNegativo(d.saldoPendiente);
  const [ultimo, ...anteriores] = estados;
  const dia = (n: number | null) => n && `Día ${n} de cada mes`;
  const condiciones: [string, ReactNode][] = [
    ["A quién se le debe", datos.contraparte],
    ["Quién debe", titulares.length === 1 ? titulares[0]!.nombre : titulares.map((t) => `${t.nombre} ${t.porcentaje} %`).join(", ")],
    ["Corte", dia(d.diaCorte)],
    ["Límite de pago", dia(d.diaLimitePago)],
    ["Límite de crédito", d.limiteCredito && formatearMonto(d.limiteCredito, moneda)],
    ["Recibiste", !esTarjeta && formatearMonto(d.montoOriginal, moneda)],
    ["Cada pago", d.pagoEsperado && formatearMonto(d.pagoEsperado, moneda)],
    ["Se paga", d.periodicidad && PERIODICIDADES[d.periodicidad]],
    ["Pagos al empezar", d.cantidadPagos],
    ["Empezó", d.fechaOrigen && fechaLarga(d.fechaOrigen)],
    ["Termina", d.fechaVencimiento && fechaLarga(d.fechaVencimiento)],
    ["Intereses", d.generaIntereses && (d.tasa ? `${d.tasa.replace(/\.?0+$/, "")} % anual` : "Sí")],
  ];
  const movimientos = `/movimientos?cuenta=${id}`;
  return (
    <>
      <div className="grid gap-1">
        <Enlace href="/deudas" className="w-fit">
          Deudas
        </Enlace>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-2xl font-semibold">{d.nombre}</h1>
          {datos.estado === "Liquidada" && !esTarjeta && <Badge variant="outline">Liquidada</Badge>}
          <Enlace href={`/deudas/${id}/editar`} className="ml-auto">
            Editar deuda
          </Enlace>
        </div>
        <p className="text-muted-foreground">{TIPOS_DEUDA[d.tipo]}</p>
      </div>
      <Seccion titulo={aFavor ? "Saldo a favor" : "Cuánto se debe"} accion={<Enlace href={movimientos}>Ver movimientos</Enlace>}>
        <Cifras
          moneda={moneda}
          cifras={[
            [aFavor ? "A favor" : "Se debe", sinSigno(d.saldoPendiente)],
            ...(datos.disponible ? [["Crédito disponible", datos.disponible] as [string, string]] : []),
            esTarjeta ? ["Intereses y comisiones", datos.totalCargos] : ["Costo hasta hoy", datos.costo!],
          ]}
        />
        {!esTarjeta && <p className="text-sm text-muted-foreground">El costo es lo que has pagado más lo que aún se debe, menos lo que recibiste.</p>}
        {esTarjeta && !ultimo && datos.proximoPago && <p className="text-sm text-muted-foreground">Cuando pase su próximo corte, SIF calculará aquí el pago mínimo. Próxima fecha de pago: {fechaLarga(datos.proximoPago)}.</p>}
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm">
            <Link href={`/movimientos/nuevo?tipo=Transferencia&destino=${id}`}>Registrar pago</Link>
          </Button>
          {esTarjeta && (
            <Button asChild size="sm" variant="outline">
              <Link href={`/movimientos/nuevo?cuenta=${id}`}>Registrar compra</Link>
            </Button>
          )}
        </div>
      </Seccion>
      {ultimo && <UltimoEstado key={`${ultimo.id}-${ultimo.estado}`} e={ultimo} moneda={moneda} />}
      {anteriores.length > 0 && (
        <Seccion titulo="Estados de cuenta anteriores">
          <ul className="divide-y text-sm">
            {anteriores.map((e) => (
              <li key={e.id} className="grid gap-1 py-2">
                <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-medium">{fechaCorta(e.corte)}</span>
                  <Badge variant={e.situacion === "MinimoNoCubierto" ? "destructive" : "secondary"}>{SITUACIONES[e.situacion]}</Badge>
                  <Monto valor={e.saldo} moneda={moneda} className="ml-auto" />
                </span>
                <span className="text-muted-foreground">
                  Mínimo {e.estado === "Confirmado" ? "confirmado" : "estimado"} {formatearMonto(e.minimo, moneda)}, pagado {formatearMonto(e.pagado, moneda)} hasta el {fechaCorta(e.limite)}
                </span>
              </li>
            ))}
          </ul>
        </Seccion>
      )}
      <Seccion titulo="Condiciones">
        <Datos datos={condiciones} />
      </Seccion>
      <Historial titulo="Pagos" vacio="Aún no hay pagos registrados." filas={datos.pagos} moneda={moneda} ruta={`${movimientos}&tipo=Transferencia`} />
      <Historial titulo="Intereses y comisiones" vacio="Aún no hay cargos registrados." filas={datos.cargos} moneda={moneda} ruta={`${movimientos}&tipo=Gasto`} />
      <Seccion titulo="Registrar un cargo" id="cargo">
        <p className="text-sm text-muted-foreground">Intereses o comisiones que te cobraron, con su IVA incluido. Suben lo que se debe.</p>
        <Formulario accion={cargo.bind(null, id)} boton="Registrar cargo" variante="outline" limpiar>
          <div className="grid gap-4 sm:grid-cols-2">
            <Seleccion
              id="clase"
              etiqueta="Qué te cobraron"
              opciones={[
                ["intereses", "Intereses"],
                ["comisiones", "Una comisión u otro cargo"],
              ]}
            />
            <Campo id="monto_cargo" etiqueta={`Cuánto (${moneda})`} inputMode="decimal" autoComplete="off" required />
            <Campo id="fecha_cargo" etiqueta="Cuándo" type="date" defaultValue={fecha} max={fecha} required />
            {miembros.length > 1 ? (
              <Seleccion id="de_quien" etiqueta="De quién es el gasto" opciones={[...miembros.map((m): [string, string] => [m.id, m.nombre]), [COMPARTIDO, "Compartido"]]} defaultValue={titulares.length === 1 ? titulares[0]!.id : COMPARTIDO} />
            ) : (
              <input type="hidden" name="de_quien" value={miembros[0]?.id} />
            )}
          </div>
          <Campo id="notas_cargo" etiqueta="Nota (opcional)" maxLength={500} />
          <Casilla name="ya_incluido">Ya estaba incluido en el saldo inicial. Se guarda como referencia, sin cambiar lo que se debe.</Casilla>
        </Formulario>
      </Seccion>
      {esTarjeta && (
        <Seccion titulo="Plásticos y tarjetas digitales" accion={<Enlace href={`/tarjetas?cuenta=${id}`}>Registrar tarjeta</Enlace>}>
          {tarjetas.length > 0 ? (
            <ul className="grid gap-1 text-sm">
              {tarjetas.map((t) => (
                <li key={t.id}>{[t.alias, `${TIPOS_TARJETA[t.tipo]} ${MODALIDADES[t.modalidad].toLowerCase()} •••• ${t.terminacion}`, `la usa ${t.usa}`].filter(Boolean).join(" · ")}</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Registra la tuya y las adicionales para saber quién hizo cada compra.</p>
          )}
        </Seccion>
      )}
      <Seccion titulo="Cuadrar con el banco" id="cuadrar">
        <p className="text-sm text-muted-foreground">Si lo que se debe no coincide, escribe el saldo real. SIF registra un ajuste por la diferencia, que no cuenta como gasto.</p>
        <Formulario key={fechaCuadre} accion={cuadrar} boton="Cuadrar" variante="outline" limpiar>
          <input type="hidden" name="producto" value={id} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo id="saldo_real" etiqueta={`Cuánto se debe (${moneda})`} inputMode="decimal" autoComplete="off" defaultValue={saldoCuadre} required />
            <Campo id="fecha_cuadre" etiqueta="Al terminar el día" type="date" defaultValue={fechaCuadre ?? fecha} max={fecha} required />
          </div>
          <Campo id="nota" etiqueta="Nota" ayuda="Por qué hacía falta el ajuste." defaultValue={fechaCuadre && `Saldo del banco al corte del ${fechaCorta(fechaCuadre)}`} maxLength={500} required />
        </Formulario>
      </Seccion>
    </>
  );
}
