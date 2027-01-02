import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Campo } from "@/components/campo";
import { Enlace } from "@/components/enlace";
import { Formulario } from "@/components/formulario";
import { Monto } from "@/components/monto";
import { Seccion } from "@/components/seccion";
import { Seleccion } from "@/components/seleccion";
import { SelectorConcepto, SelectorMeta } from "@/components/selector-plan";
import { SelectorEtiquetas } from "@/components/selector-etiquetas";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { esCero, esNegativo, formatearMonto, sinSigno } from "@/lib/dinero";
import { fechaCorta, fechaHora, fechaLarga, hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { nombreEstado } from "@/modules/reparto/porCobrar";
import { describirReparto } from "@/modules/reparto/reglas";
import { aceptaCategoria, ESTADOS, TIPOS } from "@/modules/transacciones/catalogos";
import { detalleMovimiento, nombreTarjeta, opcionesCategoria } from "@/modules/transacciones/consultas";
import { avisoDisponible } from "@/modules/transacciones/movimientos";
import { opcionesEtiqueta } from "@/modules/etiquetas/etiquetas";
import { opcionesMeta } from "@/modules/metas/vinculo";
import { soloMes } from "@/modules/presupuesto/catalogos";
import { opcionesConcepto } from "@/modules/presupuesto/vinculo";
import { opcionesServicio } from "@/modules/servicios/vinculo";
import { anular, borrar, clasificar } from "../acciones";
import { CamposContexto } from "../campos-contexto";
import { Importe, llegada, marcaCorreccion, tituloMovimiento } from "../importe";
import { Adjuntos } from "./adjuntos";
import { contarCambio } from "./historia";
import { ServicioDelGasto } from "./servicio";

export const metadata = { title: "Movimiento" };

/** Lo que acaba de pasar al volver de corregir o deshacer. */
const LISTO: Record<string, string> = {
  nuevo: "Listo. Este es el movimiento correcto; el anterior quedó deshecho.",
  monto: "Listo. Se deshizo la diferencia y el movimiento quedó con el monto correcto.",
  datos: "Listo. Se guardaron los cambios.",
  confirmado: "Listo. Se confirmó y los saldos ya cambiaron.",
  deshecho: "Listo. Se deshizo y los saldos ya cambiaron.",
};

/** EP-10 HU-09, con la clasificación de HU-05 y la cadena de correcciones de HU-12. */
export default async function PaginaMovimiento({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const { listo } = await searchParams;
  const mensaje = listo && Object.hasOwn(LISTO, listo) ? LISTO[listo] : undefined;
  const datos = await conPerfil(async (db, p) => {
    const m = await detalleMovimiento(db, p.id, id);
    return m && { m, servicios: m.cambiaServicio ? await opcionesServicio(db, p.id, hoy()) : [], metas: m.cambiaVinculo ? await opcionesMeta(db, p.id) : [], conceptos: m.cambiaVinculo && (!m.concepto || m.concepto.abierto) ? await opcionesConcepto(db, p.id) : [], usadas: (await opcionesEtiqueta(db, p.id)).map((e) => e.nombre), categorias: await opcionesCategoria(db, p.id), aviso: mensaje && m.fila.productoOrigenId ? await avisoDisponible(db, p.id, m.fila.productoOrigenId) : undefined };
  });
  if (!datos) notFound();
  const { m, categorias, servicios, metas, conceptos, usadas, aviso } = datos;
  const { fila } = m;
  const quienes = m.titulares.map((t) => (m.titulares.length === 1 ? t.nombre : `${t.nombre} ${t.porcentaje} %`)).join(", ");
  const renglones = (
    [
      [m.estado === "Confirmada" ? "Fecha" : "Se esperaba para el", fechaLarga(m.fecha)],
      ["Lo que se esperaba", m.estado === "Confirmada" && fila.fuePlaneada && `${formatearMonto(fila.montoEsperado!, m.moneda)} el ${fechaLarga(fila.fechaEsperada!)}`],
      [m.tipo === "Ajuste" ? "Cuenta" : "Salió de", m.origen],
      [m.tipo === "Ajuste" ? "Cuenta" : "Llegó a", m.destino],
      ["Llegaron", llegada(m)],
      ["Tipo de cambio", fila.tipoCambioAplicado && `${fila.tipoCambioAplicado.replace(/\.?0+$/, "")} pesos por dólar`],
      [m.tipo === "Ingreso" ? "Recibió" : "Pagó", (m.tipo === "Ingreso" || m.tipo === "Gasto") && quienes],
      ["Contraparte", m.contraparte],
      ["Categoría", m.categoria],
      ["Tarjeta", m.tarjeta && `${nombreTarjeta(m.tarjeta)}, la usa ${m.tarjeta.usa}`],
      [
        "A meses",
        m.aMeses && (
          <>
            {m.aMeses.cancelada
              ? `${m.aMeses.meses} mensualidades, ya sin efecto.`
              : `${m.aMeses.cobradas} de ${m.aMeses.meses} mensualidades cobradas${m.aMeses.proximoCorte ? `. ${formatearMonto(m.aMeses.proximoMonto!, m.moneda)} en el corte del ${fechaCorta(m.aMeses.proximoCorte)}` : ""}.`}{" "}
            <Enlace href={`/deudas/${m.aMeses.deudaId}#meses`}>Ver en {m.aMeses.tarjeta}</Enlace>
          </>
        ),
      ],
      [
        "Servicio",
        m.servicio && (
          <>
            <Enlace href={`/servicios/${m.servicio.id}`}>{m.servicio.nombre}</Enlace>
            {fila.fechaOcurrencia ? `, pago del ${fechaCorta(fila.fechaOcurrencia)}` : ", cargo extra"}
          </>
        ),
      ],
      ["Meta", m.meta && <><Enlace href={`/metas/${m.meta.id}`}>{m.meta.nombre}</Enlace>{fila.sentidoMeta === "Retiro" ? ", retiro" : ", aportación"}</>],
      ["Presupuesto", m.concepto && <><Enlace href={`/presupuesto/conceptos/${m.concepto.id}`}>{m.concepto.nombre}</Enlace>, {soloMes(m.concepto.periodo)}</>],
      ["Cobro de", m.gasto && <Enlace href={`/movimientos/${m.gasto.id}`}>El gasto del {fechaCorta(m.gasto.fecha)}</Enlace>],
      ["Notas", m.notas && <span className="whitespace-pre-line">{m.notas}</span>],
    ] as [string, ReactNode][]
  ).filter(([, valor]) => valor);
  const nombres = new Map(categorias.map((c) => [c.id, c.nombre]));
  const historia = m.bitacora.flatMap((b) => contarCambio(b, m.moneda, nombres).map((que) => ({ cuando: b.cuando, que })));
  const marca = marcaCorreccion(m);
  const partes = m.partes.filter((p) => !esCero(p.parte));
  const abierto = m.estado === "Confirmada" && !m.esReversion;
  const [corregible, reversible] = [abierto && !m.corregidoPor && !(m.aMeses && m.tipo === "Ajuste"), abierto && m.deshecho !== "todo"];
  return (
    <>
      {mensaje && (
        <Alert role="status">
          <AlertDescription>{[mensaje, aviso].filter(Boolean).join(" ")}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-1">
        <Enlace href="/movimientos">Movimientos</Enlace>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="min-w-0 text-2xl font-semibold break-words">{tituloMovimiento(m)}</h1>
          <Badge variant="secondary">{m.esCobro ? "Cobro" : TIPOS[m.tipo]}</Badge>
          {m.estado !== "Confirmada" && <Badge variant="outline">{ESTADOS[m.estado]}</Badge>}
          {marca && <Badge variant="outline">{marca}</Badge>}
          <Importe movimiento={m} className="ml-auto text-2xl font-semibold" />
        </div>
      </div>
      {m.estado === "Planeada" && (
        <>
          <div className="flex flex-wrap gap-3">
            <Button asChild>
              <Link href={`/movimientos/${id}/confirmar`}>Ya pasó</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/movimientos/${id}/cambiar`}>Cambiar</Link>
            </Button>
          </div>
          <details className="group">
            <summary className="w-fit cursor-pointer text-sm text-primary underline-offset-4 hover:underline">Ya no va a pasar</summary>
            <div className="grid gap-4 pt-4 sm:grid-cols-2">
              <div className="grid content-start gap-2">
                <p className="text-sm text-muted-foreground">Anúlalo para que quede como registro de lo que habías planeado.</p>
                <Formulario accion={anular.bind(null, id)} boton="Anular" variante="outline" />
              </div>
              <div className="grid content-start gap-2">
                <p className="text-sm text-muted-foreground">Bórralo si lo anotaste por error. No queda en tu lista.</p>
                <Formulario accion={borrar.bind(null, id)} boton="Borrar" variante="outline" />
              </div>
            </div>
          </details>
        </>
      )}
      {(corregible || reversible) && (
        <div className="flex flex-wrap gap-3">
          {corregible && (
            <Button asChild variant="outline">
              <Link href={`/movimientos/${id}/corregir`}>Corregir</Link>
            </Button>
          )}
          {reversible && (
            <Button asChild variant="outline">
              <Link href={`/movimientos/${id}/deshacer`}>{m.tipo === "Ajuste" ? "Deshacer" : "Deshacer o devolver"}</Link>
            </Button>
          )}
        </div>
      )}
      {m.cadena.length > 1 && (
        <Seccion titulo="Qué pasó con este movimiento">
          <ol className="grid gap-2">
            {m.cadena.map((c, i) => (
              <li key={c.id} className="flex flex-wrap items-baseline gap-x-3">
                <span className="text-sm text-muted-foreground">{i === 0 ? "Se registró" : c.esReversion ? "Se deshizo" : c.corregidoPor ? "Se corrigió" : "Quedó así"}</span>
                {c.id === id ? <span className="font-medium">{tituloMovimiento(c)} (este)</span> : <Enlace href={`/movimientos/${c.id}`}>{tituloMovimiento(c)}</Enlace>}
                <span className="text-sm text-muted-foreground">
                  {[c.tipo !== "Transferencia" && c.tipo !== "Ajuste" && (c.origen ?? c.destino), fechaCorta(c.fecha)].filter(Boolean).join(", ")}
                </span>
                <Importe movimiento={c} className="ml-auto" />
              </li>
            ))}
          </ol>
        </Seccion>
      )}
      <Seccion titulo="Datos">
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {renglones.map(([nombre, valor]) => (
            <div key={nombre} className="min-w-0">
              <dt className="text-sm text-muted-foreground">{nombre}</dt>
              <dd className="break-words">{valor}</dd>
            </div>
          ))}
        </dl>
      </Seccion>
      {partes.length > 0 && (
        <Seccion titulo={m.esCobro ? "A quién se le devolvió" : "De quién es"}>
          <ul className="grid gap-1">
            {partes.map((p) => (
              <li key={p.nombre} className="flex justify-between gap-3">
                <span className="min-w-0 break-words">{p.nombre}</span>
                <Monto valor={p.parte} moneda={m.moneda} />
              </li>
            ))}
          </ul>
          {m.esCobro && <p className="text-sm text-muted-foreground">No cuenta como ingreso: es dinero que ya era suyo.</p>}
          {m.ambito === "Compartido" && !m.esCobro && <p className="text-sm text-muted-foreground">Compartido: {m.reparto?.criterio === "porcentaje" ? describirReparto(m.reparto.partes) : "se repartió por monto"}.</p>}
        </Seccion>
      )}
      {m.deben.length > 0 && (
        <Seccion titulo="Lo que te deben de este gasto" accion={<Enlace href="/por-cobrar">Ir a Por cobrar</Enlace>}>
          <ul className="grid gap-2">
            {m.deben.map((d) => (
              <li key={d.id} className="grid gap-0.5">
                <span className="flex flex-wrap items-baseline gap-x-3">
                  <span className="min-w-0 break-words">{d.quien}</span>
                  <Badge variant="outline">{nombreEstado(d)}</Badge>
                  <Monto valor={d.monto} moneda={m.moneda} className="ml-auto" />
                </span>
                {d.estado === "Parcial" && <span className="text-sm text-muted-foreground">Faltan {formatearMonto(d.pendiente, m.moneda)}</span>}
                {!esCero(d.reducido) && <span className="text-sm text-muted-foreground">Bajó {formatearMonto(d.reducido, m.moneda)} por una devolución o corrección.</span>}
                {d.condonado && !esCero(d.condonado) && <span className="text-sm text-muted-foreground">Se dieron por perdidos {formatearMonto(d.condonado, m.moneda)}, que ya cuentan como gasto de quien pagó.</span>}
              </li>
            ))}
          </ul>
          {m.cobros.length > 0 && (
            <p className="flex flex-wrap gap-x-3 text-sm">
              <span className="text-muted-foreground">Cobros:</span>
              {m.cobros.map((c) => (
                <Enlace key={c.id} href={`/movimientos/${c.id}`}>
                  {formatearMonto(c.monto!, m.moneda)} el {fechaCorta(c.fecha!)}
                </Enlace>
              ))}
            </p>
          )}
        </Seccion>
      )}
      {fila.soloReferencia && <p className="text-sm text-muted-foreground">Solo es una referencia: ya estaba incluido en el saldo inicial de la deuda y no cambió ningún saldo.</p>}
      {m.efectos.length > 0 && (
        <Seccion titulo="Cómo cambió tus saldos">
          <ul className="grid gap-1">
            {m.efectos.map((e) => (
              <li key={e.nombre} className="flex justify-between gap-3">
                <span className="min-w-0 break-words">
                  {e.nombre}
                  {e.deuda && <span className="text-sm text-muted-foreground"> · se debe {esNegativo(e.cambio) ? "menos" : "más"}</span>}
                </span>
                <Monto valor={e.deuda ? sinSigno(e.cambio) : e.cambio} moneda={e.moneda} />
              </li>
            ))}
          </ul>
        </Seccion>
      )}
      <Seccion titulo="Clasificación y notas">
        {m.estado !== "Anulada" && <Formulario accion={clasificar.bind(null, id)} boton="Guardar cambios" variante="outline">
          {m.tipo !== "Ajuste" && !m.esCobro && (
            <Seleccion
              id="categoria"
              etiqueta="Categoría"
              opciones={categorias.filter((c) => c.id === fila.categoriaId || (c.activa && c.aplica.includes(m.tipo) && aceptaCategoria(m.tipo, m.tipoProducto, c.clave))).map((c) => [c.id, c.nombre])}
              defaultValue={fila.categoriaId ?? undefined}
            />
          )}
          {(servicios.length > 0 || (m.servicio && m.cambiaServicio)) && (
            <ServicioDelGasto
              servicios={m.servicio && !servicios.some((s) => s.id === m.servicio!.id) ? [...servicios, { ...m.servicio, proximos: [] }] : servicios}
              actual={m.servicio && { servicioId: m.servicio.id, ocurrencia: fila.fechaOcurrencia ?? "" }}
            />
          )}
          {m.cambiaVinculo && !m.esCobro && (
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectorMeta
                metas={m.meta && !metas.some((x) => x.id === m.meta!.id) ? [...metas, { ...m.meta, activa: false, destinoId: null }] : metas}
                tipo={m.tipo}
                sale={fila.productoOrigenId ?? ""}
                llega={fila.productoDestinoId ?? ""}
                inicial={m.meta?.id ?? ""}
                sentidoInicial={fila.sentidoMeta}
              />
              {!m.servicio && <SelectorConcepto conceptos={conceptos} tipo={m.tipo} fecha={m.fecha} actual={m.concepto?.abierto ? m.concepto : undefined} />}
            </div>
          )}
          {m.tipo !== "Ajuste" && <CamposContexto inicial={fila} heredada={m.servicio && fila.necesidadPercibida} />}
          <Campo id="notas" etiqueta="Notas" maxLength={1000} defaultValue={fila.notas ?? ""} required={m.tipo === "Ajuste"} />
          <SelectorEtiquetas key={m.etiquetas.join()} existentes={usadas} inicial={m.etiquetas} />
        </Formulario>}
        <p className="text-sm text-muted-foreground">{m.estado === "Planeada" ? "El monto, la fecha y la cuenta se cambian en Cambiar, arriba." : m.estado === "Anulada" ? "Está anulado y ya no cambia." : corregible ? "Si lo que está mal es el monto, la fecha o la cuenta, usa Corregir, arriba." : "El monto, la fecha y las cuentas ya no se cambian."}</p>
      </Seccion>
      <Seccion titulo="Archivos">
        <Adjuntos id={id} archivos={m.adjuntos} />
      </Seccion>
      <Seccion titulo="Historia">
        <ol className="grid gap-2 text-sm">
          {historia.map((h, i) => (
            <li key={i} className="grid gap-x-4 sm:grid-cols-[11rem_1fr]">
              <span className="text-muted-foreground">{fechaHora(h.cuando)}</span>
              <span className="min-w-0 break-words">{h.que}</span>
            </li>
          ))}
        </ol>
      </Seccion>
    </>
  );
}
