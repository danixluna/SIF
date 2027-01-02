import { esCero, paraCampo, restarMontos } from "@/lib/dinero";
import { mismoReparto } from "@/modules/reparto/reglas";
import { COMPARTIDO } from "@/modules/transacciones/catalogos";
import type { DetalleMovimiento, OpcionesMovimiento } from "@/modules/transacciones/consultas";
import type { MovimientoInicial } from "./nuevo/formulario-movimiento";

/** Lo que ya tiene un movimiento, para abrir el formulario al corregirlo, cambiarlo o confirmarlo. Lo que ya no está activo queda por elegir. */
export function inicialDe(m: DetalleMovimiento, o: OpcionesMovimiento, { monto, montoDestino, deshecho = false }: { monto: string; montoDestino: string; deshecho?: boolean }): MovimientoInicial {
  const { fila } = m;
  const activo = (pid: string | null) => o.productos.find((p) => p.id === pid)?.id ?? "";
  const suyo = fila.ambito === "Compartido" ? m.reparto : null;
  const deSiempre = o.reparto && { criterio: "porcentaje", valores: Object.fromEntries(o.reparto.map((p) => [p.miembroId, p.porcentaje])) };
  return {
    motivo: fila.motivo,
    motivoLibre: fila.motivoLibre,
    tipoDecision: fila.tipoDecision,
    necesidadPercibida: fila.necesidadPercibida,
    resultadoEsperado: fila.resultadoEsperado,
    cuenta: activo(fila.productoOrigenId ?? fila.productoDestinoId),
    destino: m.tipo === "Transferencia" ? activo(fila.productoDestinoId) : "",
    sentido: fila.productoOrigenId ? "baja" : "sube",
    monto,
    moneda: m.moneda,
    cobro: m.servicio && fila.fechaOcurrencia ? { importe: paraCampo(m.servicio.importe), moneda: m.servicio.moneda } : undefined,
    montoDestino,
    meses: m.aMeses ? String(m.aMeses.meses) : "",
    categoria: o.categorias.find((c) => c.id === fila.categoriaId)?.id ?? null,
    tarjeta: o.tarjetas.find((t) => t.id === fila.tarjetaId)?.id ?? "",
    deQuien: fila.ambito === "Compartido" ? COMPARTIDO : (o.miembros.find((x) => x.id === fila.responsableMiembroId)?.id ?? (fila.responsableMiembroId && o.miembros.length > 1 ? "" : null)),
    reparto: suyo && !mismoReparto(suyo, deSiempre) ? { criterio: suyo.criterio, valores: suyo.criterio === "monto" ? Object.fromEntries(Object.entries(suyo.valores).map(([mid, v]) => [mid, paraCampo(v)])) : suyo.valores } : null,
    contraparte: fila.contraparteId,
    notas: fila.notas ?? "",
    heredada: fila.servicioId ? fila.necesidadPercibida : null,
    etiquetas: m.etiquetas,
    porCobrar: m.deben
      .map((d) => ({ de: d.id, contraparte: d.contraparteId, monto: deshecho ? d.monto : restarMontos(d.monto, [d.reducido]), fecha: d.compromiso ?? "", notas: d.notas ?? "" }))
      .filter((d) => !esCero(d.monto))
      .map((d) => ({ ...d, monto: paraCampo(d.monto) })),
  };
}
