"use client";

import { useState } from "react";
import { Campo } from "@/components/campo";
import { Casilla } from "@/components/casilla";
import { Formulario } from "@/components/formulario";
import { Seleccion } from "@/components/seleccion";
import type { Accion } from "@/lib/formularios";
import { formatearMonto } from "@/lib/dinero";
import { cn } from "@/lib/utils";
import { PRIORIDADES } from "@/modules/metas/catalogos";
import { finMes, inicioMes, MODALIDADES_DEUDA, soloMes, TIPOS_CONCEPTO, type Modalidad, type TipoConcepto } from "@/modules/presupuesto/catalogos";
import type { ServicioFuera } from "@/modules/presupuesto/presupuestos";
import { PERIODICIDADES } from "@/modules/servicios/catalogos";
import { COMPARTIDO } from "@/modules/transacciones/catalogos";
import type { OpcionesMovimiento } from "@/modules/transacciones/consultas";

export interface ConceptoInicial {
  nombre: string;
  monto: string;
  categoria: string;
  deQuien: string;
  periodicidad: string;
  fecha: string;
  soloEsteMes: boolean;
  cuenta: string;
  destino: string;
  modalidad: string;
  prioridad: string;
  obligatorio: boolean;
  /** Del servicio o la deuda, que no cambian. */
  ligadoA?: string;
  esTarjeta?: boolean;
}

interface Propiedades {
  accion: Accion;
  periodo: string;
  datos: Pick<OpcionesMovimiento, "productos" | "categorias" | "miembros">;
  /** Los que faltan en el mes. */
  servicios: ServicioFuera[];
  tipoInicial: TipoConcepto;
  inicial?: ConceptoInicial;
}

/** EP-9 HU-02 y HU-03. */
export function FormularioConcepto({ accion, tipoInicial, inicial, ...resto }: Propiedades) {
  const [tipo, setTipo] = useState(tipoInicial);
  return (
    <Formulario accion={accion} boton={inicial ? "Guardar cambios" : "Agregar"}>
      {inicial ? (
        <input type="hidden" name="tipo" value={tipo} />
      ) : (
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">Qué es</legend>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(TIPOS_CONCEPTO) as TipoConcepto[]).map((t) => (
              <label key={t} className={cn("cursor-pointer rounded-full border px-3 py-1 text-sm hover:bg-accent has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50", tipo === t && "border-primary bg-accent font-medium")}>
                <input type="radio" name="tipo" value={t} checked={tipo === t} onChange={() => setTipo(t)} className="sr-only" />
                {TIPOS_CONCEPTO[t]}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <Campos key={tipo} {...resto} tipo={tipo} inicial={inicial} />
    </Formulario>
  );
}

function Campos({ tipo, inicial, periodo, datos, servicios }: Omit<Propiedades, "accion" | "tipoInicial"> & { tipo: TipoConcepto }) {
  const { productos, miembros } = datos;
  const [servicioId, setServicio] = useState("");
  const [deudaId, setDeuda] = useState("");
  const [modalidad, setModalidad] = useState(inicial?.modalidad || "PagoObjetivo");
  const [deQuien, setDeQuien] = useState(inicial?.deQuien ?? (miembros.length > 1 ? COMPARTIDO : (miembros[0]?.id ?? "")));
  const [cuenta, setCuenta] = useState(inicial?.cuenta ?? "");

  const servicio = servicios.find((s) => s.id === servicioId);
  const deudas = productos.filter((p) => p.tipo === "Deuda");
  const esTarjeta = inicial ? inicial.esTarjeta : deudas.find((d) => d.id === deudaId)?.esTarjeta;
  const modalidades = (Object.keys(MODALIDADES_DEUDA) as Modalidad[]).filter((m) => m !== "PagoMinimo" || esTarjeta);
  const elegida = modalidades.includes(modalidad as Modalidad) ? modalidad : "PagoObjetivo";
  const [esServicio, esDeuda, esAhorro] = [tipo === "Servicio", tipo === "Deuda", tipo === "AhorroProgramado"];
  const calculado = esDeuda && elegida !== "PagoObjetivo";
  const nombre = (p: (typeof productos)[number]) => (p.moneda === "USD" ? `${p.nombre} (USD)` : p.nombre);
  // Un gasto puede ir a la tarjeta de crédito; lo demás sale de dinero que ya se tiene.
  const cuentas = productos.filter((p) => tipo === "GastoOperativo" || esServicio || p.tipo !== "Deuda").map((p): [string, string] => [p.id, nombre(p)]);
  const categorias = datos.categorias.filter((c) => c.aplica.includes(tipo === "IngresoEsperado" ? "Ingreso" : "Gasto"));

  if (esServicio && !inicial && servicios.length === 0) return <p className="text-sm text-muted-foreground">Todos los servicios que tocan en {soloMes(periodo)} ya están en el presupuesto.</p>;
  if (esDeuda && !inicial && deudas.length === 0) return <p className="text-sm text-muted-foreground">No tienes deudas activas registradas.</p>;
  return (
    <div className="grid gap-4">
      {inicial?.ligadoA && <p className="text-sm text-muted-foreground">{esServicio ? "Es el servicio" : "Es el pago de"} {inicial.ligadoA}{esServicio && ". Cada cuándo y en qué fecha se cambian en el servicio"}.</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        {esServicio && !inicial && (
          <Seleccion
            id="servicio"
            etiqueta="Cuál servicio"
            opciones={servicios.map((s) => [s.id, s.nombre])}
            vacia="Elige uno"
            value={servicioId}
            onChange={(e) => {
              const s = servicios.find((x) => x.id === e.target.value);
              setServicio(e.target.value);
              if (!s) return;
              if (s.deQuien === COMPARTIDO ? miembros.length > 1 : miembros.some((m) => m.id === s.deQuien)) setDeQuien(s.deQuien);
              setCuenta(productos.some((p) => p.id === s.productoId) ? s.productoId! : "");
            }}
            required
          />
        )}
        {esDeuda && !inicial && <Seleccion id="deuda" etiqueta="Cuál deuda" opciones={deudas.map((d) => [d.id, d.nombre])} vacia="Elige una" value={deudaId} onChange={(e) => setDeuda(e.target.value)} required />}
        {esDeuda && (
          <Seleccion
            id="modalidad"
            etiqueta="Cuánto piensas pagar"
            ayuda={elegida === "PagoMinimo" ? "El de su último estado de cuenta. Si cambia, SIF te ofrece actualizarlo." : elegida === "Liquidacion" ? "Lo que se debe hoy. Si cambia, SIF te ofrece actualizarlo." : undefined}
            opciones={modalidades.map((m) => [m, MODALIDADES_DEUDA[m]])}
            value={elegida}
            onChange={(e) => setModalidad(e.target.value)}
          />
        )}
        {(inicial || (!esServicio && !esDeuda)) && (
          <Campo id="nombre" etiqueta="Nombre" ayuda={inicial ? undefined : { GastoOperativo: "Por ejemplo, “Comida”.", IngresoEsperado: "Por ejemplo, “Sueldo”.", AhorroProgramado: "Por ejemplo, “Colchón”.", Servicio: undefined, Deuda: undefined }[tipo]} defaultValue={inicial?.nombre} maxLength={60} required />
        )}
        {!calculado && (
          <Campo
            id="monto"
            etiqueta={esServicio && !inicial ? "Cuánto cada vez (MXN, opcional)" : "Cuánto cada vez (MXN)"}
            ayuda={servicio ? `Vacío, lo que cobra hoy: ${formatearMonto(servicio.importe, servicio.moneda)}.` : undefined}
            inputMode="decimal"
            autoComplete="off"
            defaultValue={inicial?.monto}
            required={!esServicio || Boolean(inicial)}
          />
        )}
        {!esServicio && !calculado && <Seleccion id="periodicidad" etiqueta="Cada cuándo" opciones={Object.entries(PERIODICIDADES)} defaultValue={inicial?.periodicidad ?? "Mensual"} />}
        {!esServicio && (
          <Campo
            id="fecha"
            etiqueta={inicial ? "Una de sus fechas" : "Primera fecha"}
            ayuda="Las demás se cuentan desde ahí."
            type="date"
            max={finMes(periodo)}
            defaultValue={inicial?.fecha ?? inicioMes(periodo)}
            required
          />
        )}
        {(tipo === "GastoOperativo" || tipo === "IngresoEsperado") && (
          <Seleccion id="categoria" etiqueta="Categoría" ayuda="Lo que registres con ella cuenta aquí." opciones={categorias.map((c) => [c.id, c.nombre])} vacia="Elige una" defaultValue={inicial?.categoria ?? ""} required />
        )}
        {miembros.length > 1 ? (
          <Seleccion id="de_quien" etiqueta="De quién es" opciones={[[COMPARTIDO, "Del hogar"], ...miembros.map((m): [string, string] => [m.id, m.nombre])]} vacia={deQuien ? undefined : "Elige una opción"} value={deQuien} onChange={(e) => setDeQuien(e.target.value)} required />
        ) : (
          <input type="hidden" name="de_quien" value={deQuien} />
        )}
        <Seleccion
          id="cuenta"
          etiqueta={tipo === "IngresoEsperado" ? "A dónde llega (opcional)" : "De dónde sale (opcional)"}
          ayuda="Hace falta para anotarlo en Movimientos."
          opciones={cuentas}
          vacia="Aún no sé"
          value={cuenta}
          onChange={(e) => setCuenta(e.target.value)}
        />
        {esAhorro && <Seleccion id="destino" etiqueta="A dónde va (opcional)" ayuda="Lo que transfieras ahí cuenta aquí." opciones={productos.filter((p) => p.tipo !== "Deuda" && p.id !== cuenta).map((p) => [p.id, nombre(p)])} vacia="Aún no sé" defaultValue={inicial?.destino ?? ""} />}
      </div>
      {esDeuda && esTarjeta && <p className="text-sm text-muted-foreground">Si ya pusiste como gastos tus compras con esta tarjeta, pagarlas las cuenta otra vez en lo disponible.</p>}
      <Casilla name="solo_este_mes" defaultChecked={inicial?.soloEsteMes}>
        Solo en {soloMes(periodo)}: no lo copies al mes siguiente
      </Casilla>
      <details className="group">
        <summary className="w-fit cursor-pointer text-sm text-primary underline-offset-4 hover:underline">Más opciones</summary>
        <div className="grid gap-4 pt-4 sm:grid-cols-2">
          <Seleccion id="prioridad" etiqueta="Prioridad" opciones={Object.entries(PRIORIDADES)} vacia="Sin indicar" defaultValue={inicial?.prioridad ?? ""} />
          <Casilla name="obligatorio" defaultChecked={inicial?.obligatorio}>
            Es obligatorio: va primero en la lista
          </Casilla>
        </div>
      </details>
    </div>
  );
}
