"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formatearMonto } from "@/lib/dinero";
import { archivoSubido, borrarArchivos, permisoDeSubida } from "@/lib/almacen";
import { fechaLarga, hoy } from "@/lib/fechas";
import { intentar, leerContraparte, leerPorcentajes, texto, type EstadoFormulario } from "@/lib/formularios";
import { conPerfil } from "@/lib/sesion";
import { guardarAdjunto, prepararAdjunto, quitarAdjunto } from "@/modules/adjuntos/adjuntos";
import type { Tipo } from "@/modules/transacciones/catalogos";
import { corregirMovimiento, deshacerMovimiento } from "@/modules/transacciones/correcciones";
import { clasificarMovimiento, registrarMovimiento, type NuevoMovimiento } from "@/modules/transacciones/movimientos";
import { anularPlaneado, borrarPlaneado, cambiarPlaneado, confirmarPlaneado } from "@/modules/transacciones/planeadas";

const CON_ARTICULO: Record<Tipo, string> = { Gasto: "el gasto", Ingreso: "el ingreso", Transferencia: "la transferencia", Ajuste: "el ajuste" };

const leerContexto = (datos: FormData) => ({
  motivo: texto(datos, "motivo"),
  motivoLibre: texto(datos, "motivo_libre"),
  decision: texto(datos, "decision"),
  necesidad: texto(datos, "necesidad"),
  resultado: texto(datos, "resultado"),
  notas: texto(datos, "notas"),
  etiquetas: leerEtiquetas(datos),
});
/** Lo que envía <SelectorEtiquetas>; nada si el formulario no lo lleva. */
const leerEtiquetas = (datos: FormData) => (datos.has("con_etiquetas") ? [...datos.getAll("etiqueta").map(String), texto(datos, "etiqueta_nueva")] : undefined);
const leerServicio = (datos: FormData) => (datos.has("servicio") ? { servicioId: texto(datos, "servicio"), ocurrencia: texto(datos, "ocurrencia") } : undefined);
/** Lo que envían <SelectorMeta> y <SelectorConcepto>; nada si el formulario no los lleva. */
const leerPlan = (datos: FormData) => ({
  meta: datos.has("meta") ? { metaId: texto(datos, "meta"), sentido: texto(datos, "sentido_meta") } : undefined,
  concepto: datos.has("concepto") ? { conceptoId: texto(datos, "concepto") } : undefined,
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
  planeado: texto(datos, "planeado") === "1",
  servicio: leerServicio(datos),
  ...leerPlan(datos),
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
      const movimiento = leerMovimiento(datos);
      const m = await registrarMovimiento(db, p.id, movimiento, hoy());
      if (movimiento.planeado) return `Se anotó ${CON_ARTICULO[tipo as Tipo]} de ${formatearMonto(m.monto, m.moneda)} para el ${fechaLarga(movimiento.fecha)}.`;
      return [`Se registró ${CON_ARTICULO[tipo as Tipo]} de ${formatearMonto(m.monto, m.moneda)}.`, m.aviso].filter(Boolean).join(" ");
    }),
  );
  revalidatePath("/", "layout");
  return resultado;
}

/** EP-5 HU-06: el pago de un servicio, ya hecho o planeado. Al terminar regresa al servicio. */
export async function pagarServicio(servicioId: string, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const movimiento = leerMovimiento(datos);
  const resultado = await intentar(() => conPerfil(async (db, p) => void (await registrarMovimiento(db, p.id, movimiento, hoy()))));
  if (resultado.error) return resultado;
  revalidatePath("/", "layout");
  redirect(`/servicios/${servicioId}?listo=${movimiento.planeado ? "anotado" : "pagado"}`);
}

/** HU-02: cambia lo que se espera de un planeado. */
export async function cambiar(id: string, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil((db, p) => cambiarPlaneado(db, p.id, id, leerMovimiento(datos), hoy())));
  if (resultado.error) return resultado;
  revalidatePath("/", "layout");
  redirect(`/movimientos/${id}?listo=datos`);
}

/** HU-03. */
export async function confirmar(id: string, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil(async (db, p) => void (await confirmarPlaneado(db, p.id, id, leerMovimiento(datos), hoy()))));
  if (resultado.error) return resultado;
  revalidatePath("/", "layout");
  redirect(`/movimientos/${id}?listo=confirmado`);
}

/** HU-04. */
export async function anular(id: string): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil((db, p) => anularPlaneado(db, p.id, id)), "Listo. Quedó como anulado.");
  revalidatePath("/", "layout");
  return resultado;
}

/** HU-10: solo un planeado. */
export async function borrar(id: string): Promise<EstadoFormulario> {
  let rutas: string[] = [];
  const resultado = await intentar(() =>
    conPerfil(async (db, p) => {
      rutas = await borrarPlaneado(db, p.id, id);
    }),
  );
  if (resultado.error) return resultado;
  await borrarArchivos(rutas);
  revalidatePath("/", "layout");
  redirect("/movimientos");
}

/** HU-13: valida el archivo y da a dónde lo sube el navegador. */
export async function prepararSubida(id: string, archivo: { nombre: string; tipo: string; bytes: number }): Promise<{ error?: string; ruta?: string; url?: string }> {
  let permiso = { ruta: "", url: "" };
  const { error } = await intentar(async () => {
    const ruta = await conPerfil((db, p) => prepararAdjunto(db, p.id, id, archivo));
    permiso = { ruta, url: await permisoDeSubida(ruta) };
  });
  return error ? { error } : permiso;
}

/** HU-13: cuando el navegador terminó de subirlo. Lo que no se puede guardar se quita del almacén. */
export async function terminarSubida(id: string, ruta: string, nombre: string): Promise<EstadoFormulario> {
  const resultado = await intentar(async () => {
    const archivo = await archivoSubido(ruta);
    await conPerfil((db, p) => guardarAdjunto(db, p.id, id, ruta, nombre, archivo));
  });
  if (resultado.error) await borrarArchivos([ruta]);
  revalidatePath(`/movimientos/${id}`);
  return resultado;
}

export async function quitarArchivo(id: string, adjuntoId: string): Promise<EstadoFormulario> {
  let ruta = "";
  const resultado = await intentar(() =>
    conPerfil(async (db, p) => {
      ruta = await quitarAdjunto(db, p.id, adjuntoId);
    }),
  );
  if (ruta) await borrarArchivos([ruta]);
  revalidatePath(`/movimientos/${id}`);
  return resultado;
}

/** HU-05, HU-06 y HU-13. */
export async function clasificar(id: string, _: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await intentar(() => conPerfil((db, p) => clasificarMovimiento(db, p.id, id, { ...leerContexto(datos), categoriaId: texto(datos, "categoria"), servicio: leerServicio(datos), ...leerPlan(datos) })), "Guardado.");
  revalidatePath("/", "layout");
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
