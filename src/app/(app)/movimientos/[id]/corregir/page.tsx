import { notFound, redirect } from "next/navigation";
import { Campo } from "@/components/campo";
import { Enlace } from "@/components/enlace";
import { Formulario } from "@/components/formulario";
import { Seleccion } from "@/components/seleccion";
import { esCero, formatearMonto, paraCampo, restarMontos } from "@/lib/dinero";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { TIPOS_CONTRAPARTE } from "@/modules/contrapartes/contrapartes";
import { mismoReparto } from "@/modules/reparto/reglas";
import { COMPARTIDO, opciones } from "@/modules/transacciones/catalogos";
import { detalleMovimiento, opcionesMovimiento } from "@/modules/transacciones/consultas";
import { ajustesPosteriores, pendiente } from "@/modules/transacciones/correcciones";
import { corregir } from "../../acciones";
import { tituloMovimiento } from "../../importe";
import { FormularioMovimiento, type MovimientoInicial } from "../../nuevo/formulario-movimiento";
import { AvisoAjustes } from "../avisos";

export const metadata = { title: "Corregir movimiento" };

/** EP-10 HU-12. */
export default async function PaginaCorregir({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const datos = await conPerfil(async (db, p) => {
    const m = await detalleMovimiento(db, p.id, id);
    return m && { m, opciones: await opcionesMovimiento(db, p.id, [m.fila.productoOrigenId, m.fila.productoDestinoId]), ajustes: await ajustesPosteriores(db, p.id, id), ...(await pendiente(db, p.id, id)) };
  });
  if (!datos) notFound();
  const { m, queda, quedaDestino, ajustes } = datos;
  const { fila } = m;
  if (m.esReversion || m.corregidoPor || (m.aMeses && m.tipo === "Ajuste") || m.estado !== "Confirmada") redirect(`/movimientos/${id}`);

  // Si ya se deshizo una parte, se corrige lo que queda; si se deshizo todo, se parte de lo que se capturó.
  const deshecho = esCero(queda);
  const monto = paraCampo(deshecho ? m.monto : queda);
  const { productos, categorias, tarjetas, miembros, contrapartes } = datos.opciones;
  const activo = (pid: string | null) => productos.find((p) => p.id === pid)?.id ?? "";
  const accion = corregir.bind(null, id);
  const suyo = fila.ambito === "Compartido" ? m.reparto : null;
  const deSiempre = datos.opciones.reparto && { criterio: "porcentaje", valores: Object.fromEntries(datos.opciones.reparto.map((p) => [p.miembroId, p.porcentaje])) };
  const inicial: MovimientoInicial = {
    motivo: fila.motivo,
    motivoLibre: fila.motivoLibre,
    tipoDecision: fila.tipoDecision,
    necesidadPercibida: fila.necesidadPercibida,
    resultadoEsperado: fila.resultadoEsperado,
    cuenta: activo(fila.productoOrigenId ?? fila.productoDestinoId),
    destino: m.tipo === "Transferencia" ? activo(fila.productoDestinoId) : "",
    sentido: fila.productoOrigenId ? "baja" : "sube",
    monto,
    montoDestino: fila.montoDestino ? paraCampo(quedaDestino && !esCero(quedaDestino) ? quedaDestino : fila.montoDestino) : "",
    meses: m.aMeses ? String(m.aMeses.meses) : "",
    categoria: categorias.find((c) => c.id === fila.categoriaId)?.id ?? null,
    tarjeta: tarjetas.find((t) => t.id === fila.tarjetaId)?.id ?? "",
    deQuien: fila.ambito === "Compartido" ? COMPARTIDO : (miembros.find((x) => x.id === fila.responsableMiembroId)?.id ?? (fila.responsableMiembroId && miembros.length > 1 ? "" : null)),
    reparto: suyo && !mismoReparto(suyo, deSiempre) ? { criterio: suyo.criterio, valores: suyo.criterio === "monto" ? Object.fromEntries(Object.entries(suyo.valores).map(([mid, v]) => [mid, paraCampo(v)])) : suyo.valores } : null,
    contraparte: fila.contraparteId,
    notas: fila.notas ?? "",
    porCobrar: m.deben
      .map((d) => ({ de: d.id, contraparte: d.contraparteId, monto: deshecho ? d.monto : restarMontos(d.monto, [d.reducido]), fecha: d.compromiso ?? "", notas: d.notas ?? "" }))
      .filter((d) => !esCero(d.monto))
      .map((d) => ({ ...d, monto: paraCampo(d.monto) })),
  };
  return (
    <>
      <div className="grid gap-1">
        <Enlace href={`/movimientos/${id}`}>{tituloMovimiento(m)}</Enlace>
        <h1 className="text-2xl font-semibold">{m.esCobro ? "Corregir cobro" : m.tipo === "Ajuste" ? "Corregir ajuste" : "Corregir movimiento"}</h1>
        <p className="text-muted-foreground">Cambia lo que esté mal y guarda. Tus saldos se acomodan solos y el movimiento original queda en la historia.</p>
      </div>
      <AvisoAjustes ajustes={ajustes} />
      {m.deshecho === "parte" && (
        <p className="text-sm">
          Registraste {formatearMonto(m.monto, m.moneda)} y ya se deshizo una parte. Aquí corriges los {formatearMonto(queda, m.moneda)} que quedan.
        </p>
      )}
      {m.cobros.length > 0 && <p className="text-sm">Lo que ya te pagaron de este gasto se conserva y pasa al movimiento correcto.</p>}
      {m.deben.some((d) => d.estado === "Condonada") && <p className="text-sm">Lo que diste por perdido volverá a quedar pendiente si cambias el monto, la fecha, la cuenta o de quién es.</p>}
      {m.esCobro ? (
        <Formulario accion={accion} boton="Guardar corrección">
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo id="monto" etiqueta={`Cuánto te pagó (${m.moneda})`} inputMode="decimal" autoComplete="off" defaultValue={monto} required />
            <Seleccion
              id="cuenta"
              etiqueta="A dónde llegó"
              opciones={productos.filter((p) => p.moneda === m.moneda && (p.tipo === "Cuenta" || p.tipo === "Apartado")).map((p) => [p.id, p.nombre])}
              vacia="Elige una"
              defaultValue={inicial.cuenta}
              required
            />
            <Campo id="fecha" etiqueta="Cuándo" type="date" defaultValue={m.fecha} max={hoy()} required />
            <Campo id="notas" etiqueta="Notas (opcional)" maxLength={1000} defaultValue={inicial.notas} />
          </div>
        </Formulario>
      ) : (
        <FormularioMovimiento datos={datos.opciones} tiposContraparte={opciones(TIPOS_CONTRAPARTE)} hoy={hoy()} tipoInicial={m.tipo} cuentaInicial={inicial.cuenta} fechaInicial={m.fecha} accion={accion} inicial={inicial} />
      )}
    </>
  );
}
