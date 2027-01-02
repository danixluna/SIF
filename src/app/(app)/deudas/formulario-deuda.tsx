"use client";

import { useState, useTransition } from "react";
import { Campo } from "@/components/campo";
import { Casilla } from "@/components/casilla";
import { Formulario } from "@/components/formulario";
import { Seleccion } from "@/components/seleccion";
import { SelectorContraparte, type Nuevas } from "@/components/selector-contraparte";
import { Button } from "@/components/ui/button";
import { fechaLarga } from "@/lib/fechas";
import type { Accion } from "@/lib/formularios";
import type { OpcionContraparte } from "@/modules/contrapartes/contrapartes";
import { llevaCantidadPagos, PERIODICIDADES, TIPOS_DEUDA } from "@/modules/deudas/catalogos";
import { CamposTitulares } from "../cuentas/campos-titulares";
import { calcularPago } from "./acciones";

/** Con lo que abre al editar (HU-02). El tipo, la moneda, el monto original y el saldo no cambian. */
export interface DeudaInicial {
  tipo: string;
  nombre: string;
  contraparteId: string;
  titulares: Record<string, string>;
  vencimiento: string;
  pagoEsperado: string;
  periodicidad: string;
  generaIntereses: boolean;
  tasa: string;
  diaCorte: string;
  diaLimite: string;
  limiteCredito: string;
  /** Para proponer otra vez el pago. */
  saldo: string;
}

/** El último corte que ya pasó, con el último día del mes si no tiene ese día (P2-04). Solo para proponer una fecha. */
function ultimoCorte(hoy: string, dia: string): string | null {
  const n = Number(dia);
  if (!Number.isInteger(n) || n < 1 || n > 31) return null;
  const [a, m] = hoy.split("-").map(Number) as [number, number, number];
  const en = (mes: number) => new Date(Date.UTC(a, mes, Math.min(n, new Date(Date.UTC(a, mes + 1, 0)).getUTCDate()))).toISOString().slice(0, 10);
  return en(m - 1) <= hoy ? en(m - 1) : en(m - 2);
}

/** EP-4 HU-01 y HU-02. */
export function FormularioDeuda({
  accion,
  inicial,
  tipoInicial = "TarjetaCredito",
  hoy,
  miembros,
  propuesta,
  contrapartes,
  tiposContraparte,
}: {
  accion: Accion;
  inicial?: DeudaInicial;
  tipoInicial?: string;
  hoy: string;
  miembros: { id: string; nombre: string; principal: boolean }[];
  propuesta?: Record<string, string>;
  contrapartes: OpcionContraparte[];
  tiposContraparte: [string, string][];
}) {
  const [tipo, setTipo] = useState(inicial?.tipo ?? tipoInicial);
  const [nuevas, setNuevas] = useState<Nuevas>({});
  const [corte, setCorte] = useState(inicial?.diaCorte ?? "");
  const [fecha, setFecha] = useState(hoy);
  const [genera, setGenera] = useState(inicial?.generaIntereses ?? false);
  const [saldo, setSaldo] = useState(inicial?.saldo ?? "");
  const [tasa, setTasa] = useState(inicial?.tasa ?? "");
  const [periodicidad, setPeriodicidad] = useState(inicial?.periodicidad ?? "");
  const [cantidad, setCantidad] = useState("");
  const [pago, setPago] = useState(inicial?.pagoEsperado ?? "");
  const [error, setError] = useState<string>();
  const [calculando, calcular] = useTransition();

  const esTarjeta = tipo === "TarjetaCredito";
  const fechaCorte = esTarjeta ? ultimoCorte(hoy, corte) : null;
  const sugerir = () =>
    calcular(async () => {
      const r = await calcularPago({ saldo, tasa: genera ? tasa : "", periodicidad, cantidadPagos: cantidad });
      setError(r.error);
      if (r.pago) setPago(r.pago);
    });

  return (
    <Formulario accion={accion} boton={inicial ? "Guardar cambios" : "Crear deuda"}>
      {!inicial && <Seleccion id="tipo" etiqueta="Qué es" value={tipo} onChange={(e) => setTipo(e.target.value)} opciones={Object.entries(TIPOS_DEUDA)} />}
      <Campo id="nombre" etiqueta="Nombre" ayuda={esTarjeta ? "Como la reconocen en casa, por ejemplo “Nu” o “BBVA Azul”." : undefined} defaultValue={inicial?.nombre} maxLength={60} required />
      <SelectorContraparte prefijo="contraparte" etiqueta={esTarjeta ? "De qué banco es" : "A quién se le debe"} contrapartes={contrapartes} tipos={tiposContraparte} inicial={inicial?.contraparteId} nuevas={nuevas} setNuevas={setNuevas} />
      <CamposTitulares etiqueta="Quién debe" miembros={miembros} propuesta={propuesta} actuales={inicial?.titulares} />
      {!inicial && <Seleccion id="moneda" etiqueta="Moneda" ayuda="No se puede cambiar después." opciones={[["MXN", "Pesos (MXN)"], ["USD", "Dólares (USD)"]]} />}
      {esTarjeta && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Campo id="dia_corte" etiqueta="Día de corte" inputMode="numeric" autoComplete="off" placeholder="1 a 31" value={corte} onChange={(e) => setCorte(e.target.value)} required />
          <Campo id="dia_limite" etiqueta="Día límite de pago" inputMode="numeric" autoComplete="off" placeholder="1 a 31" defaultValue={inicial?.diaLimite} required />
          <Campo id="limite_credito" etiqueta="Límite de crédito" inputMode="decimal" autoComplete="off" defaultValue={inicial?.limiteCredito} />
        </div>
      )}
      {inicial && esTarjeta && <p className="text-sm text-muted-foreground">Si cambias el corte, el día límite o el límite de crédito, cuenta desde el siguiente estado de cuenta.</p>}
      {!inicial && (
        <div className="grid gap-4 sm:grid-cols-2">
          {!esTarjeta && (
            <>
              <Campo id="monto_original" etiqueta="Cuánto recibiste" ayuda="Lo que te depositaron o lo que costó, sin intereses ni comisiones." inputMode="decimal" autoComplete="off" required />
              <Campo id="fecha_origen" etiqueta="Desde cuándo (opcional)" type="date" max={hoy} />
            </>
          )}
          <Campo
            id="saldo"
            etiqueta="Cuánto se debe"
            ayuda={esTarjeta ? "Si está en ceros, déjalo vacío. Si tienes saldo a favor, ponlo en negativo." : "Puede ser más de lo que recibiste, si ya incluye comisiones o intereses."}
            inputMode="decimal"
            autoComplete="off"
            value={saldo}
            onChange={(e) => setSaldo(e.target.value)}
            required={!esTarjeta}
          />
          <Campo id="fecha" etiqueta="Al día" type="date" value={fecha} max={hoy} onChange={(e) => setFecha(e.target.value)} required />
        </div>
      )}
      {!inicial && fechaCorte && fecha !== fechaCorte && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-primary/30 bg-accent/50 px-3 py-2 text-sm">
          <p>Para ver tu pago mínimo desde hoy, escribe lo que debías en tu último corte, el {fechaLarga(fechaCorte)}, y después registra lo que compraste o pagaste desde entonces.</p>
          <Button type="button" size="sm" variant="outline" onClick={() => setFecha(fechaCorte)}>
            Usar la fecha del corte
          </Button>
        </div>
      )}
      <Casilla name="genera_intereses" checked={genera} onChange={(e) => setGenera(e.target.checked)}>
        Cobra intereses
      </Casilla>
      {genera && <Campo id="tasa" etiqueta="Tasa anual (%, opcional)" ayuda="La tasa anual del contrato. No es el CAT." inputMode="decimal" autoComplete="off" value={tasa} onChange={(e) => setTasa(e.target.value)} />}
      {!esTarjeta && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Seleccion id="periodicidad" etiqueta="Cada cuándo se paga" opciones={Object.entries(PERIODICIDADES)} vacia="Sin fecha fija" value={periodicidad} onChange={(e) => setPeriodicidad(e.target.value)} />
            {llevaCantidadPagos(tipo) && (
              <Campo id="cantidad_pagos" etiqueta={inicial ? "Pagos que faltan, para calcular" : "Cuántos pagos faltan (opcional)"} inputMode="numeric" autoComplete="off" value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
            )}
            <Campo id="pago_esperado" etiqueta="De cuánto es cada pago (opcional)" inputMode="decimal" autoComplete="off" value={pago} onChange={(e) => setPago(e.target.value)} />
            <Campo id="vencimiento" etiqueta="Cuándo termina (opcional)" type="date" defaultValue={inicial?.vencimiento} />
          </div>
          {llevaCantidadPagos(tipo) && (
            <div className="grid justify-items-start gap-1">
              <Button type="button" size="sm" variant="outline" onClick={sugerir} disabled={calculando}>
                {calculando ? "Calculando…" : "Calcular cada pago"}
              </Button>
              <p role="status" className={error ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>
                {error ?? "Lo estima con lo que se debe, la tasa y los pagos que faltan. Puedes cambiarlo."}
              </p>
            </div>
          )}
        </>
      )}
    </Formulario>
  );
}
