"use client";

import { useRef, useState } from "react";
import { Campo } from "@/components/campo";
import { Seleccion } from "@/components/seleccion";
import { formatearMonto } from "@/lib/dinero";
import { fechaCorta } from "@/lib/fechas";
import type { PosiblePago } from "@/modules/servicios/servicios";
import { buscarPagos } from "./acciones";

/** EP-5 HU-01 (U-9): desde qué pago se cuentan los demás. Si es el último, ofrece enlazar el gasto que ya está en SIF. */
export function FechaDelPago({ hoy, inicial }: { hoy: string; inicial?: { fecha: string; ultimo: boolean } }) {
  const [ultimo, setUltimo] = useState(inicial?.ultimo ?? false);
  const [fecha, setFecha] = useState(inicial?.fecha ?? "");
  const [pago, setPago] = useState("");
  /** null mientras no se ha buscado. */
  const [posibles, setPosibles] = useState<PosiblePago[] | null>(null);
  const busqueda = useRef(0);

  const buscar = async (esUltimo: boolean, dia: string, form: HTMLFormElement | null) => {
    const esta = ++busqueda.current;
    setPago("");
    setPosibles(null);
    if (!esUltimo || !dia || dia > hoy || !form) return;
    const datos = new FormData(form);
    const encontrados = await buscarPagos(dia, String(datos.get("proveedor_id") ?? ""), String(datos.get("importe") ?? "")).catch(() => null);
    // Solo cuenta la búsqueda más reciente.
    if (esta === busqueda.current) setPosibles(encontrados);
  };

  return (
    <>
      <Seleccion
        id="cual_pago"
        etiqueta="Qué pago recuerdas"
        opciones={[["proximo", "El próximo"], ["ultimo", "El último que ya pagué"]]}
        value={ultimo ? "ultimo" : "proximo"}
        onChange={(e) => {
          const es = e.target.value === "ultimo";
          setUltimo(es);
          void buscar(es, fecha, e.target.form);
        }}
      />
      <Campo
        id="fecha_pago"
        etiqueta={ultimo ? "Fecha del último pago" : "Fecha del próximo pago"}
        ayuda="Los demás se cuentan desde ahí."
        type="date"
        value={fecha}
        max={ultimo ? hoy : undefined}
        onChange={(e) => {
          setFecha(e.target.value);
          void buscar(ultimo, e.target.value, e.target.form);
        }}
        required
      />
      {posibles &&
        (posibles.length > 0 ? (
          <Seleccion
            id="pago"
            etiqueta="¿Ya está en tus movimientos? (opcional)"
            ayuda="Si eliges uno, queda como pago de este servicio. No se registra otra vez ni cambia tus saldos."
            opciones={posibles.map((p) => [p.id, [fechaCorta(p.fecha), formatearMonto(p.monto, p.moneda), p.contraparte ?? p.categoria, p.producto].filter(Boolean).join(" · ")])}
            vacia="No enlazar ninguno"
            value={pago}
            onChange={(e) => setPago(e.target.value)}
          />
        ) : (
          <p role="status" className="self-center text-sm text-muted-foreground">
            No hay gastos cerca de esa fecha para enlazar. Puedes guardar el servicio así.
          </p>
        ))}
    </>
  );
}
