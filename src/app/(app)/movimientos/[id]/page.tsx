import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Campo } from "@/components/campo";
import { Enlace } from "@/components/enlace";
import { Formulario } from "@/components/formulario";
import { Monto } from "@/components/monto";
import { Seccion } from "@/components/seccion";
import { Seleccion } from "@/components/seleccion";
import { Badge } from "@/components/ui/badge";
import { esCero, formatearMonto } from "@/lib/dinero";
import { fechaCorta, fechaHora, fechaLarga } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { ESTADOS_POR_COBRAR } from "@/modules/reparto/porCobrar";
import { TIPOS } from "@/modules/transacciones/catalogos";
import { detalleMovimiento, nombreTarjeta, opcionesCategoria } from "@/modules/transacciones/consultas";
import { clasificar } from "../acciones";
import { CamposContexto } from "../campos-contexto";
import { Importe, llegada, tituloMovimiento } from "../importe";
import { contarCambio } from "./historia";

export const metadata = { title: "Movimiento" };

/** EP-10 HU-09, con la clasificación de HU-05. */
export default async function PaginaMovimiento({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const datos = await conPerfil(async (db, p) => {
    const m = await detalleMovimiento(db, p.id, id);
    return m && { m, categorias: await opcionesCategoria(db, p.id) };
  });
  if (!datos) notFound();
  const { m, categorias } = datos;
  const { fila } = m;
  const quienes = m.titulares.map((t) => (m.titulares.length === 1 ? t.nombre : `${t.nombre} ${t.porcentaje} %`)).join(", ");
  const renglones = (
    [
      ["Fecha", fechaLarga(m.fecha)],
      [m.tipo === "Ajuste" ? "Cuenta" : "Salió de", m.origen],
      [m.tipo === "Ajuste" ? "Cuenta" : "Llegó a", m.destino],
      ["Llegaron", llegada(m)],
      ["Tipo de cambio", fila.tipoCambioAplicado && `${fila.tipoCambioAplicado.replace(/\.?0+$/, "")} pesos por dólar`],
      [m.tipo === "Ingreso" ? "Recibió" : "Pagó", (m.tipo === "Ingreso" || m.tipo === "Gasto") && quienes],
      ["Contraparte", m.contraparte],
      ["Categoría", m.categoria],
      ["Tarjeta", m.tarjeta && `${nombreTarjeta(m.tarjeta)}, la usa ${m.tarjeta.usa}`],
      ["Cobro de", m.gasto && <Enlace href={`/movimientos/${m.gasto.id}`}>El gasto del {fechaCorta(m.gasto.fecha)}</Enlace>],
      ["Notas", m.notas && <span className="whitespace-pre-line">{m.notas}</span>],
    ] as [string, ReactNode][]
  ).filter(([, valor]) => valor);
  const nombres = new Map(categorias.map((c) => [c.id, c.nombre]));
  const historia = m.bitacora.flatMap((b) => contarCambio(b, m.moneda, nombres).map((que) => ({ cuando: b.cuando, que })));
  return (
    <>
      <div className="grid gap-1">
        <Enlace href="/movimientos">Movimientos</Enlace>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="min-w-0 text-2xl font-semibold break-words">{tituloMovimiento(m)}</h1>
          <Badge variant="secondary">{m.esCobro ? "Cobro" : TIPOS[m.tipo]}</Badge>
          <Importe movimiento={m} className="ml-auto text-2xl font-semibold" />
        </div>
      </div>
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
      {m.partes.length > 0 && (
        <Seccion titulo={m.esCobro ? "A quién se le devolvió" : "De quién es"}>
          <ul className="grid gap-1">
            {m.partes.map((p) => (
              <li key={p.nombre} className="flex justify-between gap-3">
                <span className="min-w-0 break-words">{p.nombre}</span>
                <Monto valor={p.parte} moneda={m.moneda} />
              </li>
            ))}
          </ul>
          {m.esCobro && <p className="text-sm text-muted-foreground">No cuenta como ingreso: es dinero que ya era suyo.</p>}
          {m.ambito === "Compartido" && !m.esCobro && <p className="text-sm text-muted-foreground">Compartido, con la regla de reparto que regía ese día.</p>}
        </Seccion>
      )}
      {m.deben.length > 0 && (
        <Seccion titulo="Lo que te deben de este gasto" accion={<Enlace href="/por-cobrar">Ir a Por cobrar</Enlace>}>
          <ul className="grid gap-2">
            {m.deben.map((d) => (
              <li key={d.id} className="grid gap-0.5">
                <span className="flex flex-wrap items-baseline gap-x-3">
                  <span className="min-w-0 break-words">{d.quien}</span>
                  <Badge variant="outline">{ESTADOS_POR_COBRAR[d.estado]}</Badge>
                  <Monto valor={d.monto} moneda={m.moneda} className="ml-auto" />
                </span>
                {d.estado === "Parcial" && <span className="text-sm text-muted-foreground">Faltan {formatearMonto(d.pendiente, m.moneda)}</span>}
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
      {m.efectos.length > 0 && (
        <Seccion titulo="Cómo cambió tus saldos">
          <ul className="grid gap-1">
            {m.efectos.map((e) => (
              <li key={e.nombre} className="flex justify-between gap-3">
                <span className="min-w-0 break-words">{e.nombre}</span>
                <Monto valor={e.cambio} moneda={e.moneda} />
              </li>
            ))}
          </ul>
        </Seccion>
      )}
      <Seccion titulo="Clasificación y notas">
        <Formulario accion={clasificar.bind(null, id)} boton="Guardar cambios" variante="outline">
          {m.tipo !== "Ajuste" && !m.esCobro && (
            <Seleccion
              id="categoria"
              etiqueta="Categoría"
              opciones={categorias.filter((c) => c.id === fila.categoriaId || (c.activa && c.aplica.includes(m.tipo))).map((c) => [c.id, c.nombre])}
              defaultValue={fila.categoriaId ?? undefined}
            />
          )}
          {m.tipo !== "Ajuste" && <CamposContexto inicial={fila} />}
          <Campo id="notas" etiqueta="Notas" maxLength={1000} defaultValue={fila.notas ?? ""} required={m.tipo === "Ajuste"} />
        </Formulario>
        <p className="text-sm text-muted-foreground">El monto, la fecha y las cuentas ya no se cambian. Por ahora, si hay un error, cuadra la cuenta para dejar bien su saldo; corregir el movimiento llegará más adelante.</p>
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
