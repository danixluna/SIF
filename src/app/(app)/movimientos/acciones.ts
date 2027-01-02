"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formatearMonto } from "@/lib/dinero";
import { hoy } from "@/lib/fechas";
import { intentar, leerContraparte, leerPorcentajes, texto, type EstadoFormulario } from "@/lib/formularios";
import { conPerfil } from "@/lib/sesion";
import type { Tipo } from "@/modules/transacciones/catalogos";
import { corregirMovimiento, deshacerMovimiento } from "@/modules/transacciones/correcciones";
import { clasificarMovimiento, registrarMovimiento, type NuevoMovimiento } from "@/modules/transacciones/movimientos";

const CON_ARTICULO: Record<Tipo, string> = { Gasto: "el gasto", Ingreso: "el ingreso", Transferencia: "la transferencia", Ajuste: "el ajuste" };

const leerContexto = (datos: FormData) => ({
  motivo: texto(datos, "motivo"),
  motivoLibre: texto(datos, "motivo_libre"),
  decision: texto(datos, "decision"),
  necesidad: texto(datos, "necesidad"),
  resultado: texto(datos, "resultado"),
  notas: texto(datos, "notas"),
});

/** EP-12 HU-02: lo que envía <RepartoMovimiento>; nada si se usa el predeterminado. */
const leerReparto = (datos: FormData) => {
  const criterio = texto(datos, "reparto");
  return criterio ? { criterio, valores: criterio === "monto" ? leerPartes(datos) : leerPorcentajes(datos) } : undefined;
};
const leerPartes = (datos: FormData) => Object.fromEntries([...datos].filter(([c]) => c.startsWith("parte_")).map(([c, v]) => [c.slice(6), String(v)]));

const leerMovimiento = (datos: FormData): NuevoMovimiento => ({
  ...leerContexto(datos),
  tipo: texto(datos, "tipo"),
  productoId: texto(datos, "cuenta"),
  destinoId: texto(datos, "destino"),
  sentido: texto(datos, "sentido"),
  monto: texto(datos, "monto"),
  montoDestino: texto(datos, "monto_destino"),
  fecha: texto(datos, "fecha"),
  categoriaId: texto(datos, "categoria"),
  tarjetaId: texto(datos, "tarjeta"),
  contraparte: leerContraparte(datos, "contraparte"),
  deQuien: texto(datos, "de_quien"),
  reparto: leerReparto(datos),
  meses: texto(datos, "meses"),
  sobrepago: datos.has("sobrepago"),
  porCobrar: datos.getAll("cxc").map((n) => ({
    de: texto(datos, `cxc${n}_de`),
    contraparte: leerContraparte(datos, `cxc${n}`),
    monto: texto(datos, `cxc${n}_monto`),
    fechaCompromiso: texto(datos, `cxc${n}_fecha`),
    notas: texto(datos, `cxc${n}_notas`),
  })),
});

export async function registrar(_: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await intentar(() =>
    conPerfil(async (db, p) => {
      const tipo = texto(datos, "tipo");
      const m = await registrarMovimiento(db, p.id, leerMovimiento(datos), hoy());
      return [`Se registró ${CON_ARTICULO[tipo as Tipo]} de ${formatearMonto(m.monto, m.moneda)}.`, m.aviso].filter(Boolean).join(" ");
    }),
  );
  revalidatePath("/", "layout");
  return resultado;
}

/** HU-05. */
export async function clasificar(id: string, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil((db, p) => clasificarMovimiento(db, p.id, id, { ...leerContexto(datos), categoriaId: texto(datos, "categoria") })), "Guardado.");
  revalidatePath("/movimientos", "layout");
  return resultado;
}

/** HU-12. Al terminar abre el movimiento que quedó como correcto. */
export async function corregir(id: string, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  let destino = "";
  const resultado = await intentar(() =>
    conPerfil(async (db, p) => {
      const r = await corregirMovimiento(db, p.id, id, leerMovimiento(datos), hoy());
      destino = `/movimientos/${r.id}?listo=${r.como}`;
    }),
  );
  if (resultado.error) return resultado;
  revalidatePath("/", "layout");
  redirect(destino);
}

/** HU-10. Los montos del reparto manual llegan como "parte_<id>". */
export async function deshacer(id: string, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const manual = leerPartes(datos);
  const resultado = await intentar(() =>
    conPerfil(async (db, p) => {
      await deshacerMovimiento(
        db,
        p.id,
        id,
        { caso: texto(datos, "caso"), fecha: texto(datos, "fecha"), monto: texto(datos, "monto"), montoDestino: texto(datos, "monto_destino"), modo: texto(datos, "modo"), manual, notas: texto(datos, "notas") },
        hoy(),
      );
    }),
  );
  if (resultado.error) return resultado;
  revalidatePath("/", "layout");
  redirect(`/movimientos/${id}?listo=deshecho`);
}
