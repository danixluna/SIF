"use client";

import { useState } from "react";
import { Campo } from "@/components/campo";
import { Casilla } from "@/components/casilla";
import { Formulario } from "@/components/formulario";
import { Seleccion } from "@/components/seleccion";
import { SelectorContraparte, type Nuevas } from "@/components/selector-contraparte";
import type { Accion } from "@/lib/formularios";
import { FechaDelPago } from "./fecha-del-pago";
import { CONTRATOS, METODOS_PAGO, MONEDAS, PERIODICIDADES, TIPOS_SERVICIO } from "@/modules/servicios/catalogos";
import { COMPARTIDO, NECESIDADES, opciones } from "@/modules/transacciones/catalogos";
import type { OpcionesMovimiento } from "@/modules/transacciones/consultas";

/** Con lo que abre al editar (HU-02). */
export interface ServicioInicial {
  nombre: string;
  proveedor: string;
  tipo: string;
  importe: string;
  moneda: string;
  fechaPago: string;
  ultimoPago: boolean;
  /** Ya tiene pagos: la fecha solo dice desde dónde se cuentan. */
  conPagos: boolean;
  periodicidad: string;
  producto: string;
  categoria: string;
  metodo: string;
  deQuien: string;
  necesidad: string;
  contratacion: string;
  contrato: string;
  finContrato: string;
  plazoMinimo: string;
  renovacion: boolean;
  penalizable: boolean;
  condiciones: string;
  penalizacion: string;
}

/** EP-5 HU-01 y HU-02. */
export function FormularioServicio({
  accion,
  inicial,
  datos,
  tiposContraparte,
  hoy,
}: {
  hoy: string;
  accion: Accion;
  inicial?: ServicioInicial;
  datos: Pick<OpcionesMovimiento, "productos" | "categorias" | "miembros" | "contrapartes">;
  tiposContraparte: [string, string][];
}) {
  const [nuevas, setNuevas] = useState<Nuevas>({});
  const [producto, setProducto] = useState(inicial?.producto ?? "");
  const [moneda, setMoneda] = useState(inicial?.moneda ?? "MXN");
  const [contrato, setContrato] = useState(inicial?.contrato ?? "Indeterminado");
  const [penalizable, setPenalizable] = useState(inicial?.penalizable ?? false);
  const { productos, miembros } = datos;
  const categorias = datos.categorias.filter((c) => c.aplica.includes("Gasto"));
  const deOtra = productos.find((p) => p.id === producto && p.moneda !== moneda);
  return (
    <Formulario accion={accion} boton={inicial ? "Guardar cambios" : "Crear servicio"}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo id="nombre" etiqueta="Nombre" ayuda="Por ejemplo, “Internet de la casa”." defaultValue={inicial?.nombre} maxLength={60} required />
        <Seleccion id="tipo" etiqueta="Qué es" opciones={Object.entries(TIPOS_SERVICIO)} vacia="Elige uno" defaultValue={inicial?.tipo ?? ""} required />
      </div>
      <SelectorContraparte prefijo="proveedor" etiqueta="A quién se le paga" contrapartes={datos.contrapartes} tipos={[...tiposContraparte].sort(([a], [b]) => Number(b === "Empresa") - Number(a === "Empresa"))} inicial={inicial?.proveedor} nuevas={nuevas} setNuevas={setNuevas} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo id="importe" etiqueta={`Cuánto se paga cada vez (${moneda})`} ayuda="Si varía, pon lo que sueles pagar." inputMode="decimal" autoComplete="off" defaultValue={inicial?.importe} required />
        <Seleccion id="moneda" etiqueta="En qué moneda se cobra" opciones={Object.entries(MONEDAS)} value={moneda} onChange={(e) => setMoneda(e.target.value)} />
        <Seleccion id="periodicidad" etiqueta="Cada cuándo" opciones={Object.entries(PERIODICIDADES)} defaultValue={inicial?.periodicidad ?? "Mensual"} />
        {inicial?.conPagos ? (
          <Campo id="fecha_pago" etiqueta="Fecha de uno de sus pagos" ayuda="Los demás se cuentan desde ahí." type="date" defaultValue={inicial.fechaPago} required />
        ) : (
          <FechaDelPago hoy={hoy} inicial={inicial && { fecha: inicial.fechaPago, ultimo: inicial.ultimoPago }} />
        )}
        <Seleccion id="producto" etiqueta="Con qué se paga (opcional)" ayuda={deOtra && `En cada pago anotas cuánto salió de ${deOtra.nombre} en ${deOtra.moneda}.`} opciones={productos.map((p) => [p.id, `${p.nombre}${p.moneda === "USD" ? " (USD)" : ""}`])} vacia="Cambia o aún no sé" value={producto} onChange={(e) => setProducto(e.target.value)} />
        <Seleccion id="metodo" etiqueta="Cómo se paga (opcional)" opciones={Object.entries(METODOS_PAGO)} vacia="Sin elegir" defaultValue={inicial?.metodo ?? ""} />
        <Seleccion id="categoria" etiqueta="Categoría de sus gastos" opciones={categorias.map((c) => [c.id, c.nombre])} vacia="La elijo en cada pago" defaultValue={inicial ? inicial.categoria : (categorias.find((c) => c.clave === "servicios" && !c.nombre.includes(" › "))?.id ?? "")} />
        {miembros.length > 1 ? (
          <Seleccion id="de_quien" etiqueta="De quién es" opciones={[...miembros.map((m): [string, string] => [m.id, m.nombre]), [COMPARTIDO, "Compartido"]]} vacia="Elige una opción" defaultValue={inicial?.deQuien ?? ""} required />
        ) : (
          <input type="hidden" name="de_quien" value={miembros[0]?.id ?? ""} />
        )}
        <Seleccion id="necesidad" etiqueta="Qué tan necesario es" ayuda="Sus gastos la heredan." opciones={opciones(NECESIDADES)} vacia="Elige una opción" defaultValue={inicial?.necesidad ?? ""} required />
      </div>
      <details className="group">
        <summary className="w-fit cursor-pointer text-sm text-primary underline-offset-4 hover:underline">Contrato y cancelación (opcional)</summary>
        <div className="grid gap-4 pt-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Seleccion id="contrato" etiqueta="Contrato" opciones={Object.entries(CONTRATOS)} value={contrato} onChange={(e) => setContrato(e.target.value)} />
            <Campo id="contratacion" etiqueta="Desde cuándo" type="date" defaultValue={inicial?.contratacion} />
            {contrato === "PlazoFijo" && <Campo id="fin_contrato" etiqueta="Cuándo termina" type="date" defaultValue={inicial?.finContrato} />}
            <Campo id="plazo_minimo" etiqueta="Plazo mínimo" ayuda="Por ejemplo, 12 meses." maxLength={200} defaultValue={inicial?.plazoMinimo} />
          </div>
          <Casilla name="renovacion" defaultChecked={inicial?.renovacion}>
            Se renueva solo
          </Casilla>
          <Casilla name="penalizable" checked={penalizable} onChange={(e) => setPenalizable(e.target.checked)}>
            Cobran penalización si se cancela antes
          </Casilla>
          {penalizable && <Campo id="penalizacion" etiqueta="De cuánto es la penalización" maxLength={500} defaultValue={inicial?.penalizacion} />}
          <Campo id="condiciones" etiqueta="Condiciones para cancelar" maxLength={1000} defaultValue={inicial?.condiciones} />
        </div>
      </details>
    </Formulario>
  );
}
