import Link from "next/link";
import { notFound } from "next/navigation";
import { Campo } from "@/components/campo";
import { Enlace } from "@/components/enlace";
import { FilaEditable } from "@/components/fila-editable";
import { Formulario } from "@/components/formulario";
import { Cifras, Monto } from "@/components/monto";
import { Seccion } from "@/components/seccion";
import { Seleccion } from "@/components/seleccion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { esCero } from "@/lib/dinero";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { TIPOS_CUENTA } from "@/modules/productos/cuentas";
import { detalleCuenta } from "@/modules/productos/resumen";
import { listarTarjetas, MODALIDADES, TIPOS_TARJETA } from "@/modules/tarjetas/tarjetas";
import { cuadrar, desactivar, mover, nuevoApartado, reactivar, renombrar } from "../acciones";

export const metadata = { title: "Cuenta" };

/** EP-3 HU-05 a HU-07 y HU-15. */
export default async function PaginaCuenta({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const verInactivos = (await searchParams).inactivos === "1";
  const datos = await conPerfil(async (db, p) => {
    const detalle = await detalleCuenta(db, p.id, id);
    return detalle && { ...detalle, tarjetas: (await listarTarjetas(db, p.id, { productoId: id })).filter((t) => t.estado === "Activo") };
  });
  if (!datos) notFound();
  const { cuenta, moneda, titulares, tarjetas } = datos;
  const activa = datos.estado === "Activo";
  const fecha = hoy();
  const activos = datos.apartados.filter((a) => a.estado === "Activo");
  const visibles = verInactivos ? datos.apartados : activos;
  const inactivos = datos.apartados.length - activos.length;
  const lugares: [string, string][] = [[id, `${cuenta.nombre} (disponible)`], ...activos.map((a): [string, string] => [a.id, a.nombre])];
  return (
    <>
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-2xl font-semibold">{cuenta.nombre}</h1>
          {!activa && <Badge variant="outline">Inactiva</Badge>}
          <Enlace href={`/cuentas/${id}/editar`} className="ml-auto">
            {activa ? "Editar cuenta" : "Reactivar"}
          </Enlace>
        </div>
        <p className="text-muted-foreground">
          {[TIPOS_CUENTA[cuenta.tipoCuenta], datos.institucion, titulares.length === 1 ? titulares[0]!.nombre : titulares.map((t) => `${t.nombre} ${t.porcentaje} %`).join(", ")].filter(Boolean).join(" · ")}
        </p>
      </div>
      <Seccion titulo="Saldo" accion={<Enlace href={`/movimientos?cuenta=${id}`}>Ver movimientos</Enlace>}>
        <Cifras cifras={[["Total", cuenta.saldoActual], ["Reservado", datos.reservado], ["Disponible", datos.disponible]]} moneda={moneda} />
        {activa && (
          <Button asChild size="sm" className="w-fit">
            <Link href={`/movimientos/nuevo?cuenta=${id}`}>Registrar movimiento</Link>
          </Button>
        )}
      </Seccion>
      <section className="grid gap-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-semibold">Apartados</h2>
          {inactivos > 0 && <Enlace href={verInactivos ? `/cuentas/${id}` : `/cuentas/${id}?inactivos=1`}>{verInactivos ? "Ocultar inactivos" : `Incluir inactivos (${inactivos})`}</Enlace>}
        </div>
        {visibles.length > 0 ? (
          <ul className="divide-y rounded-lg border bg-card">
            {visibles.map((a) => {
              const activo = a.estado === "Activo";
              return (
                <li key={a.id}>
                  <FilaEditable
                    resumen={
                      <>
                        <span className="min-w-0 break-words font-medium">{a.nombre}</span>
                        {!activo && <Badge variant="outline">Inactivo</Badge>}
                        <Monto valor={a.saldo} moneda={moneda} />
                      </>
                    }
                  >
                    <Formulario accion={renombrar.bind(null, a.id)} boton="Guardar nombre" variante="outline">
                      <Campo id={`nombre-${a.id}`} name="nombre" etiqueta="Nombre" defaultValue={a.nombre} maxLength={60} required />
                    </Formulario>
                    {activo && !esCero(a.saldo) ? (
                      <p className="text-sm text-muted-foreground">Para desactivarlo, primero pasa su dinero a la cuenta o a otro apartado.</p>
                    ) : (
                      <Formulario accion={(activo ? desactivar : reactivar).bind(null, a.id)} boton={activo ? "Desactivar" : "Reactivar"} variante={activo ? "destructive" : "default"} />
                    )}
                  </FilaEditable>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Un apartado reserva parte del dinero de esta cuenta para algo, sin sacarlo de ella.</p>
        )}
      </section>
      {activa && (
        <>
          {activos.length > 0 && (
            <Seccion titulo="Mover dinero" id="mover">
              <Formulario accion={mover.bind(null, id)} boton="Mover" limpiar>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Seleccion id="de" etiqueta="De" opciones={lugares} />
                  <Seleccion id="a" etiqueta="A" opciones={lugares} defaultValue={activos[0]!.id} />
                  <Campo id="monto" etiqueta={`Monto (${moneda})`} inputMode="decimal" autoComplete="off" required />
                  <Campo id="fecha_mover" etiqueta="Fecha" type="date" defaultValue={fecha} max={fecha} required />
                </div>
              </Formulario>
            </Seccion>
          )}
          <Seccion titulo="Nuevo apartado">
            <Formulario accion={nuevoApartado.bind(null, id)} boton="Crear apartado" variante="outline" limpiar>
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo id="apartado" etiqueta="Nombre del apartado" maxLength={60} required />
                <Campo id="reservar" etiqueta={`Reservar ahora (${moneda}, opcional)`} inputMode="decimal" autoComplete="off" />
              </div>
            </Formulario>
          </Seccion>
          <Seccion titulo="Cuadrar con el banco" id="cuadrar">
            <p className="text-sm text-muted-foreground">Si el saldo no coincide, escribe el real. SIF registra un ajuste por la diferencia, que no cuenta como ingreso ni como gasto.</p>
            <Formulario accion={cuadrar} boton="Cuadrar" variante="outline" limpiar>
              {activos.length > 0 ? <Seleccion id="producto" etiqueta="Qué cuadras" opciones={[[id, `${cuenta.nombre} (total, con apartados)`], ...lugares.slice(1)]} /> : <input type="hidden" name="producto" value={id} />}
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo id="saldo_real" etiqueta={`Saldo real (${moneda})`} inputMode="decimal" autoComplete="off" required />
                <Campo id="fecha_cuadre" etiqueta="Al terminar el día" type="date" defaultValue={fecha} max={fecha} required />
              </div>
              <Campo id="nota" etiqueta="Nota" ayuda="Por qué hacía falta el ajuste." maxLength={500} required />
            </Formulario>
          </Seccion>
          <Seccion titulo="Tarjetas de esta cuenta" accion={<Enlace href={`/tarjetas?cuenta=${id}`}>Registrar tarjeta</Enlace>}>
            {tarjetas.length > 0 ? (
              <ul className="grid gap-1 text-sm">
                {tarjetas.map((t) => (
                  <li key={t.id}>
                    {[t.alias, `${TIPOS_TARJETA[t.tipo]} ${MODALIDADES[t.modalidad].toLowerCase()} •••• ${t.terminacion}`, `la usa ${t.usa}`].filter(Boolean).join(" · ")}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No hay tarjetas activas.</p>
            )}
          </Seccion>
        </>
      )}
    </>
  );
}
