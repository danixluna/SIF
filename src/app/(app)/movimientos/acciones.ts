"use server";

import { revalidatePath } from "next/cache";
import { formatearMonto } from "@/lib/dinero";
import { hoy } from "@/lib/fechas";
import { intentar, leerContraparte, texto, type EstadoFormulario } from "@/lib/formularios";
import { conPerfil } from "@/lib/sesion";
import type { Tipo } from "@/modules/transacciones/catalogos";
import { clasificarMovimiento, registrarMovimiento } from "@/modules/transacciones/movimientos";

const CON_ARTICULO: Record<Tipo, string> = { Gasto: "el gasto", Ingreso: "el ingreso", Transferencia: "la transferencia", Ajuste: "el ajuste" };

const leerContexto = (datos: FormData) => ({
  motivo: texto(datos, "motivo"),
  motivoLibre: texto(datos, "motivo_libre"),
  decision: texto(datos, "decision"),
  necesidad: texto(datos, "necesidad"),
  resultado: texto(datos, "resultado"),
  notas: texto(datos, "notas"),
});

export async function registrar(_: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const resultado = await intentar(() =>
    conPerfil(async (db, p) => {
      const tipo = texto(datos, "tipo");
      const m = await registrarMovimiento(
        db,
        p.id,
        {
          ...leerContexto(datos),
          tipo,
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
          porCobrar: datos.getAll("cxc").map((n) => ({
            contraparte: leerContraparte(datos, `cxc${n}`),
            monto: texto(datos, `cxc${n}_monto`),
            fechaCompromiso: texto(datos, `cxc${n}_fecha`),
            notas: texto(datos, `cxc${n}_notas`),
          })),
        },
        hoy(),
      );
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
