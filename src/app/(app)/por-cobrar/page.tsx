import { Campo } from "@/components/campo";
import { Enlace } from "@/components/enlace";
import { FilaEditable } from "@/components/fila-editable";
import { FiltroMiembro } from "@/components/filtro-miembro";
import { Formulario } from "@/components/formulario";
import { Cifras, Monto } from "@/components/monto";
import { Seccion } from "@/components/seccion";
import { Seleccion } from "@/components/seleccion";
import { Badge } from "@/components/ui/badge";
import { esCero, formatearMonto, paraCampo } from "@/lib/dinero";
import { fechaCorta, hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { listarMiembros } from "@/modules/perfil-miembros/miembros";
import { listarPorCobrar, nombreEstado, type PorCobrar } from "@/modules/reparto/porCobrar";
import { opcionesProducto, type OpcionProducto } from "@/modules/transacciones/consultas";
import { cobrar, darPorPerdida } from "./acciones";

export const metadata = { title: "Por cobrar" };

const antiguedad = (dias: number) => (dias === 0 ? "de hoy" : dias === 1 ? "de ayer" : dias < 60 ? `de hace ${dias} días` : `de hace ${Math.floor(dias / 30)} meses`);

function Cuenta({ x, productos, fecha }: { x: PorCobrar; productos: OpcionProducto[]; fecha: string }) {
  const pendiente = !esCero(x.pendiente);
  const devolver = !esCero(x.aDevolver);
  const dinero = (valor: string) => formatearMonto(valor, x.moneda);
  const avance = [!esCero(x.cobrado) && `cobrado ${dinero(x.cobrado)}`, !esCero(x.reducido) && `bajó ${dinero(x.reducido)} por una devolución o corrección`, !esCero(x.condonado) && `perdido ${dinero(x.condonado)}`].filter(Boolean).join(", ");
  return (
    <li>
      <FilaEditable
        accion={pendiente ? "Cobrar" : "Ver"}
        resumen={
          <>
            <span className="min-w-0 font-medium break-words">{x.quien}</span>
            {x.estado !== "Pendiente" && <Badge variant="outline">{nombreEstado(x)}</Badge>}
            {x.vencida && <Badge variant="destructive">Vencida</Badge>}
            <span className="font-medium">
              {devolver ? <>Le debes {dinero(x.aDevolver)}</> : <Monto valor={pendiente ? x.pendiente : x.monto} moneda={x.moneda} />}
            </span>
            <span className="order-last w-full text-sm text-muted-foreground">
              {[x.categoria, `${fechaCorta(x.fecha)}, ${antiguedad(x.dias)}`, x.compromiso && `quedó de pagar el ${fechaCorta(x.compromiso)}`, x.suParte && x.suParte !== x.pendiente && `le tocan ${dinero(x.suParte)}`].filter(Boolean).join(" · ")}
            </span>
          </>
        }
      >
        <p className="text-sm">
          Debía {dinero(x.monto)}
          {avance && `; ${avance}`}. El dinero es de {x.acreedores.join(" y ")}, de donde salió el pago. <Enlace href={`/movimientos/${x.gastoId}`}>Ver el gasto</Enlace>
        </p>
        {x.notas && <p className="text-sm whitespace-pre-line text-muted-foreground">{x.notas}</p>}
        {devolver && <p className="text-sm">Te pagó de más, porque después hubo una devolución. Le toca recibir {dinero(x.aDevolver)}. Cuando se los des, abre su cobro desde el gasto y elige “Deshacer o devolver”.</p>}
        {pendiente && (
          <>
            {productos.length > 0 ? (
              <Formulario key={x.pendiente} accion={cobrar.bind(null, x.id)} boton="Registrar cobro">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Campo id={`monto-${x.id}`} name="monto" etiqueta={`Cuánto te pagó (${x.moneda})`} inputMode="decimal" autoComplete="off" defaultValue={paraCampo(x.pendiente)} required />
                  <Seleccion id={`cuenta-${x.id}`} name="cuenta" etiqueta="A dónde llegó" opciones={productos.map((p) => [p.id, p.nombre])} vacia={productos.length > 1 ? "Elige una" : undefined} required />
                  <Campo id={`fecha-${x.id}`} name="fecha" etiqueta="Cuándo" type="date" defaultValue={fecha} max={fecha} required />
                  <Campo id={`notas-${x.id}`} name="notas" etiqueta="Notas (opcional)" maxLength={1000} />
                </div>
              </Formulario>
            ) : (
              <p className="text-sm">Para cobrarlo necesitas una cuenta activa en {x.moneda === "USD" ? "dólares" : "pesos"}.</p>
            )}
            {x.estado !== "Condonada" && (
              <details>
                <summary className="w-fit cursor-pointer text-sm text-primary underline-offset-4 hover:underline">Ya no me lo van a pagar</summary>
                <div className="grid gap-3 pt-3">
                  <p className="text-sm text-muted-foreground">
                    Los {dinero(x.pendiente)} que faltan pasan a contar como gasto de {x.acreedores.join(" y ")}. Tus saldos no cambian. No se puede deshacer.
                  </p>
                  <Formulario accion={darPorPerdida.bind(null, x.id)} boton="Dar por perdido" variante="destructive">
                    <Campo id={`nota-${x.id}`} name="nota" etiqueta="Por qué" maxLength={500} required />
                  </Formulario>
                </div>
              </details>
            )}
          </>
        )}
      </FilaEditable>
    </li>
  );
}

/** EP-12 HU-04 a HU-06. */
export default async function PaginaPorCobrar({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const consulta = await searchParams;
  const todas = consulta.todas === "1";
  const fecha = hoy();
  const { miembros, miembro, filas, totales, cerradas, productos } = await conPerfil(async (db, p) => {
    const miembros = (await listarMiembros(db, p.id)).filter((m) => m.estado === "Activo");
    const miembro = miembros.find((m) => m.id === consulta.miembro);
    return { miembros, miembro, ...(await listarPorCobrar(db, p.id, fecha, { miembroId: miembro?.id, todas })), productos: (await opcionesProducto(db, p.id)).filter((x) => x.activo && (x.tipo === "Cuenta" || x.tipo === "Apartado")) };
  });
  const ruta = (ver: boolean) => {
    const q = new URLSearchParams({ ...(miembro && { miembro: miembro.id }), ...(ver && { todas: "1" }) }).toString();
    return q ? `/por-cobrar?${q}` : "/por-cobrar";
  };
  return (
    <>
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Por cobrar</h1>
        <p className="text-muted-foreground">Lo que te deben personas que no son de tu hogar. Nace al registrar un gasto que pagaste por alguien más.</p>
      </div>
      <FiltroMiembro ruta="/por-cobrar" todos="Todo el hogar" miembros={miembros} actual={miembro?.id} mas={todas ? { todas: "1" } : undefined} />
      {totales.map((t) => (
        <Seccion key={t.moneda} titulo={`${miembro ? `A favor de ${miembro.nombre}` : "Total"}${totales.length > 1 ? ` en ${t.moneda === "MXN" ? "pesos" : "dólares"}` : ""}`}>
          <Cifras cifras={[["Te deben", t.pendiente], ...(esCero(t.aDevolver) ? [] : [["Por devolver", t.aDevolver] as [string, string]])]} moneda={t.moneda} />
          <p className="text-sm text-muted-foreground">No se suma a tu patrimonio hasta que te paguen.</p>
        </Seccion>
      ))}
      {filas.length > 0 ? (
        <ul aria-label="Lo que te deben" className="divide-y rounded-lg border bg-card">
          {filas.map((x) => (
            <Cuenta key={x.id} x={x} productos={productos.filter((p) => p.moneda === x.moneda)} fecha={fecha} />
          ))}
        </ul>
      ) : (
        <p>
          {miembro ? `Nadie le debe a ${miembro.nombre}.` : "Nadie te debe."} Para anotar algo, <Enlace href="/movimientos/nuevo?tipo=Gasto" className="text-base">registra el gasto</Enlace> y agrega quién te debe.
        </p>
      )}
      {(cerradas > 0 || todas) && <Enlace href={ruta(!todas)}>{todas ? "Ocultar lo cobrado y lo perdido" : `Incluir lo cobrado y lo perdido (${cerradas})`}</Enlace>}
    </>
  );
}
