"use client";

import { useState } from "react";
import { Campo } from "@/components/campo";
import { Casilla } from "@/components/casilla";
import { Formulario } from "@/components/formulario";
import { Seleccion } from "@/components/seleccion";
import { RepartoMovimiento, type RepartoInicial } from "@/components/reparto-movimiento";
import { SelectorEtiquetas } from "@/components/selector-etiquetas";
import { SelectorConcepto, SelectorMeta } from "@/components/selector-plan";
import { SelectorServicio } from "@/components/selector-servicio";
import { SelectorContraparte, type Nuevas } from "@/components/selector-contraparte";
import { Button } from "@/components/ui/button";
import type { Accion } from "@/lib/formularios";
import { esNegativo, estimarEnOtra, formatearMonto, mensualidadDe, montoONada, pesosPorDolar, restarMontos, sinCeros, sinSigno, type Moneda } from "@/lib/dinero";
import { fechaLarga } from "@/lib/fechas";
import { cn } from "@/lib/utils";
import { aceptaCategoria, COMPARTIDO, opciones, TIPOS, type Tipo } from "@/modules/transacciones/catalogos";
import type { OpcionesMovimiento } from "@/modules/transacciones/consultas";
import { registrar } from "../acciones";
import { CamposContexto, type ContextoInicial } from "../campos-contexto";

type Datos = OpcionesMovimiento;
type Producto = Datos["productos"][number];

const nombre = (p: Producto) => (p.moneda === "USD" ? `${p.nombre} (USD)` : p.nombre);
/** La categoría que se propone al transferir, según a dónde llega. Son claves de las categorías base. */
const AL_LLEGAR_A: Partial<Record<Producto["tipo"], string>> = { Apartado: "ahorro", Inversion: "inversion", Deuda: "deuda" };
const TARJETA_EN_INGRESO = ["reembolsos", "contracargos"]; // RT-02: un ingreso solo lleva tarjeta si es una devolución.

/**
 * Para qué se abre: registrar algo que ya pasó o va a pasar (HU-01 y HU-02), pagar un servicio (EP-5 HU-06), corregir (HU-12), cambiar un
 * planeado (HU-02) o confirmarlo cuando pasa (HU-03).
 */
export type Modo = "nuevo" | "servicio" | "corregir" | "cambiar" | "confirmar";

/** Con lo que abre el formulario. */
export interface MovimientoInicial extends ContextoInicial {
  cuenta: string;
  destino: string;
  sentido: string;
  monto: string;
  montoDestino: string;
  /** A cuántos meses, si fue con tarjeta de crédito. */
  meses: string;
  categoria: string | null;
  tarjeta: string;
  deQuien: string | null;
  /** Si es distinto del predeterminado. */
  reparto: RepartoInicial | null;
  contraparte: string | null;
  notas: string;
  porCobrar: { de: string; contraparte: string; monto: string; fecha: string; notas: string }[];
  /** La de `monto`, si ya estaba anotado. */
  moneda?: Moneda;
  /** Si ya paga un servicio, lo que cobra hoy en cada pago. */
  cobro?: { importe: string; moneda: Moneda };
  servicio?: string;
  ocurrencia?: string;
  /** Si ya paga un servicio, su necesidad. */
  heredada?: string | null;
  etiquetas?: string[];
}

interface Propiedades {
  modo?: Modo;
  /** A dónde llega, si se abre desde una deuda o una inversión. */
  destinoInicial?: string;
  /** La meta a la que se aporta o de la que se retira, si se abre desde ella. */
  metaInicial?: string;
  inicial?: MovimientoInicial;
  datos: Datos;
  tiposContraparte: [string, string][];
  hoy: string;
}

/**
 * El tipo, la cuenta y la fecha se conservan después de guardar, para capturar varios seguidos.
 * Al corregir, un ajuste solo cambia por otro ajuste, y los demás tipos entre sí (CP-87). Un planeado conserva su tipo.
 */
export function FormularioMovimiento({
  tipoInicial,
  cuentaInicial,
  fechaInicial,
  planeadoInicial = false,
  accion = registrar,
  modo = "nuevo",
  ...resto
}: Propiedades & { tipoInicial: Tipo; cuentaInicial: string; fechaInicial?: string; planeadoInicial?: boolean; accion?: Accion }) {
  const corrige = modo === "corregir";
  const tipos = opciones(TIPOS).filter(([t]) => (modo === "nuevo" ? true : corrige ? (t === "Ajuste") === (tipoInicial === "Ajuste") : t === tipoInicial));
  const [tipo, setTipo] = useState(tipoInicial);
  const [cuenta, setCuenta] = useState(cuentaInicial);
  const [fecha, setFecha] = useState(fechaInicial ?? resto.hoy);
  const [futuro, setFuturo] = useState(planeadoInicial);
  const [guardados, setGuardados] = useState(0);
  const planeado = modo === "cambiar" || (modo !== "corregir" && modo !== "confirmar" && futuro && tipo !== "Ajuste");
  const suNombre = TIPOS[tipo].toLowerCase();
  const boton = { nuevo: planeado ? `Anotar ${suNombre}` : `Registrar ${suNombre}`, servicio: planeado ? "Anotar pago" : "Registrar pago", corregir: "Guardar corrección", cambiar: "Guardar cambios", confirmar: `Confirmar ${suNombre}` }[modo];
  const pastilla = (elegida: boolean) => cn("cursor-pointer rounded-full border px-3 py-1 text-sm hover:bg-accent has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50", elegida && "border-primary bg-accent font-medium");
  return (
    <Formulario accion={accion} boton={boton} alGuardar={() => setGuardados((n) => n + 1)}>
      <input type="hidden" name="planeado" value={planeado ? "1" : ""} />
      {tipos.length === 1 && <input type="hidden" name="tipo" value={tipo} />}
      <fieldset hidden={tipos.length === 1}>
        <legend className="mb-1.5 text-sm font-medium">{planeado ? "Qué será" : "Qué fue"}</legend>
        <div className="flex flex-wrap gap-1.5">
          {tipos.map(([valor, etiqueta]) => (
            <label
              key={valor}
              className={pastilla(tipo === valor)}
            >
              <input type="radio" name={tipos.length === 1 ? undefined : "tipo"} value={valor} checked={tipo === valor} onChange={() => setTipo(valor as Tipo)} className="sr-only" />
              {etiqueta}
            </label>
          ))}
        </div>
      </fieldset>
      {(modo === "nuevo" || modo === "servicio") && tipo !== "Ajuste" && (
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">¿Ya pasó?</legend>
          <div className="flex flex-wrap gap-1.5">
            {[false, true].map((v) => (
              <label key={String(v)} className={pastilla(futuro === v)}>
                <input
                  type="radio"
                  name="momento"
                  checked={futuro === v}
                  onChange={() => {
                    setFuturo(v);
                    if (v ? fecha < resto.hoy : fecha > resto.hoy) setFecha(resto.hoy);
                  }}
                  className="sr-only"
                />
                {v ? "Va a pasar" : "Ya pasó"}
              </label>
            ))}
          </div>
          {futuro && <p className="mt-1.5 text-xs text-muted-foreground">Se anota y no cambia tus saldos hasta que digas que ya pasó.</p>}
        </fieldset>
      )}
      <Campos key={`${tipo}-${guardados}`} {...resto} modo={modo} planeado={planeado} tipo={tipo} cuenta={cuenta} setCuenta={setCuenta} fecha={fecha} setFecha={setFecha} />
    </Formulario>
  );
}

function Campos({
  modo,
  planeado,
  inicial,
  destinoInicial,
  metaInicial,
  datos,
  tiposContraparte,
  hoy,
  tipo,
  cuenta,
  setCuenta,
  fecha,
  setFecha,
}: Propiedades & { planeado: boolean; tipo: Tipo; cuenta: string; setCuenta: (v: string) => void; fecha: string; setFecha: (v: string) => void }) {
  const [destino, setDestino] = useState(inicial?.destino ?? destinoInicial ?? "");
  const [categoria, setCategoria] = useState(inicial?.categoria ?? null);
  const [tarjeta, setTarjeta] = useState(inicial?.tarjeta ?? "");
  const [deQuien, setDeQuien] = useState(inicial?.deQuien ?? null);
  /** Lo que escribió la persona; null mientras se queda con lo propuesto. */
  const [escrito, setMonto] = useState<string | null>(null);
  const [montoDestino, setMontoDestino] = useState(inicial?.montoDestino ?? "");
  const [meses, setMeses] = useState(inicial?.meses ?? "");
  const [servicio, setServicio] = useState(inicial?.servicio ?? "");
  const [ocurrencia, setOcurrencia] = useState(inicial?.ocurrencia ?? "");
  const [nuevas, setNuevas] = useState<Nuevas>({});
  const [deudas, setDeudas] = useState<Deuda[]>(() => (inicial?.porCobrar ?? []).map((x, i) => ({ n: i + 1, monto: x.monto, inicial: x })));

  const { productos, miembros } = datos;
  const corrige = modo === "corregir";
  /** Ya está anotado o registrado: su servicio no cambia aquí. */
  const existente = modo !== "nuevo" && modo !== "servicio";
  const origen = productos.find((p) => p.id === cuenta);
  const llega = productos.find((p) => p.id === destino);
  const categorias = datos.categorias.filter((c) => c.aplica.includes(tipo) && aceptaCategoria(tipo, origen?.tipo, c.clave));
  const propuesta = tipo === "Transferencia" && llega ? categorias.find((c) => c.clave === (AL_LLEGAR_A[llega.tipo] ?? "otro") && !c.nombre.includes(" › "))?.id : undefined;
  // Al cambiar de tipo o de cuenta, la categoría que tenía puede ya no aplicar.
  const idCategoria = (categorias.some((c) => c.id === categoria) ? categoria : propuesta) ?? "";

  const conTarjeta = tipo === "Gasto" || (tipo === "Ingreso" && TARJETA_EN_INGRESO.includes(categorias.find((c) => c.id === idCategoria)?.clave ?? ""));
  const tarjetas = datos.tarjetas.filter((t) => !cuenta || t.productoId === cuenta);

  const pagador = origen?.titulares.length === 1 ? origen.titulares[0]! : undefined;
  const porOmision = miembros.length < 2 ? (miembros[0]?.id ?? "") : origen ? (pagador && miembros.some((m) => m.id === pagador) ? pagador : COMPARTIDO) : "";
  const dueno = deQuien ?? porOmision;

  /** Propone lo del servicio, sin pisar lo que ya se escribió. */
  const pagar = (id: string) => {
    setServicio(id);
    const s = datos.servicios.find((x) => x.id === id);
    setOcurrencia(s?.proximos[0] ?? "");
    if (!s) return;
    if (!escrito) setMonto(null);
    if (s.categoriaId) setCategoria(s.categoriaId);
    if (!cuenta && s.productoId && productos.some((p) => p.id === s.productoId)) setCuenta(s.productoId);
    if (deQuien === null && (s.deQuien === COMPARTIDO ? miembros.length > 1 : miembros.some((m) => m.id === s.deQuien))) setDeQuien(s.deQuien);
    if (planeado && s.proximos[0]) setFecha(s.proximos[0] < hoy ? hoy : s.proximos[0]);
  };
  const conServicio = tipo === "Gasto" && !existente && datos.servicios.length > 0;
  const elegido = conServicio ? datos.servicios.find((s) => s.id === servicio) : undefined;
  const heredada = conServicio ? elegido?.necesidad : inicial?.heredada;

  // U-8: el servicio cobra en su moneda. Si la cuenta es de otra, lo planeado es un estimado y lo pagado se captura.
  const cobro = elegido ?? (modo === "cambiar" || modo === "confirmar" ? inicial?.cobro : undefined);
  const moneda = origen?.moneda ?? cobro?.moneda ?? "MXN";
  const deOtra = cobro !== undefined && cobro.moneda !== moneda;
  const estimado = deOtra && datos.tipoCambio ? estimarEnOtra(cobro.importe, cobro.moneda, datos.tipoCambio.mxnPorUsd) : null;
  const propuesto = () => {
    if (!cobro) return inicial?.monto ?? "";
    if (existente && inicial?.moneda === moneda && !(modo === "confirmar" && deOtra)) return inicial.monto;
    return deOtra ? ((planeado && estimado) || "") : cobro.importe;
  };
  const monto = escrito ?? propuesto();

  const yaContado = !planeado && [origen, llega].find((p) => p?.ultimoAjuste && fecha < p.ultimoAjuste && (modo !== "corregir" || (p.id !== inicial?.cuenta && p.id !== inicial?.destino)));
  const lista = (ps: Producto[]) => ps.map((p): [string, string] => [p.id, nombre(p)]);
  const total = montoONada(monto);
  const deben = tipo === "Gasto" && !planeado ? deudas.map((d) => montoONada(d.monto)) : [];
  const hogar = total && deben.every((d) => d !== null) ? restarMontos(total, deben as string[]) : null;
  const cuantos = /^\d{1,2}$/.test(meses) ? Number(meses) : 0;
  const entreMonedas = tipo === "Transferencia" && origen && llega && origen.moneda !== llega.moneda;

  const ayudaServicio = () => {
    if (!deOtra) return undefined;
    const cobra = formatearMonto(cobro.importe, cobro.moneda);
    if (planeado)
      return datos.tipoCambio
        ? `El servicio cobra ${cobra}. Esto es un estimado, a ${sinCeros(datos.tipoCambio.mxnPorUsd)} pesos por dólar.`
        : `El servicio cobra ${cobra}. Pon un estimado; si capturas un tipo de cambio en Cuentas, SIF lo calcula.`;
    const tasa = total && (conServicio ? ocurrencia : true) && (moneda === "USD" ? pesosPorDolar(cobro.importe, total) : pesosPorDolar(total, cobro.importe));
    return tasa ? `Si el servicio cobró ${cobra}, el dólar salió a ${tasa} pesos.` : `El servicio cobra ${cobra}. Pon lo que salió de la cuenta${estimado ? `, cerca de ${formatearMonto(estimado, moneda)}` : ""}.`;
  };

  const pago = montoONada(entreMonedas ? montoDestino : monto);

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Seleccion
          id="cuenta"
          etiqueta={(planeado ? { Gasto: "De dónde va a salir", Ingreso: "A dónde va a llegar", Transferencia: "De dónde va a salir", Ajuste: "Cuenta" } : { Gasto: "De dónde salió", Ingreso: "A dónde llegó", Transferencia: "De dónde salió", Ajuste: "Cuenta" })[tipo]}
          opciones={lista(productos)}
          vacia="Elige una"
          value={cuenta}
          onChange={(e) => {
            setCuenta(e.target.value);
            setTarjeta("");
            if (e.target.value === destino) setDestino("");
          }}
          required
        />
        {tipo === "Transferencia" && (
          <Seleccion id="destino" etiqueta={planeado ? "A dónde va a llegar" : "A dónde llegó"} opciones={lista(productos.filter((p) => p.id !== cuenta))} vacia="Elige una" value={destino} onChange={(e) => setDestino(e.target.value)} required />
        )}
        {tipo === "Ajuste" && (
          <Seleccion
            id="sentido"
            etiqueta="El saldo"
            opciones={[
              ["baja", origen?.tipo === "Deuda" ? "Baja (se debe menos)" : "Baja"],
              ["sube", origen?.tipo === "Deuda" ? "Sube (se debe más)" : "Sube"],
            ]}
            defaultValue={inicial?.sentido}
          />
        )}
        <Campo id="monto" etiqueta={`${planeado ? "Cuánto esperas" : entreMonedas || deOtra ? "Cuánto salió" : "Monto"} (${moneda})`} ayuda={ayudaServicio()} inputMode="decimal" autoComplete="off" value={monto} onChange={(e) => setMonto(e.target.value)} required />
        {entreMonedas && !planeado && (
          <Campo id="monto_destino" etiqueta={`Cuánto llegó (${llega.moneda})`} ayuda="El tipo de cambio se calcula con los dos montos." inputMode="decimal" autoComplete="off" value={montoDestino} onChange={(e) => setMontoDestino(e.target.value)} required />
        )}
        <Campo id="fecha" etiqueta={planeado ? "Para cuándo" : "Cuándo"} type="date" value={fecha} min={planeado && !existente ? hoy : undefined} max={planeado ? undefined : hoy} onChange={(e) => setFecha(e.target.value)} required />
        {tipo !== "Ajuste" && (
          <Seleccion id="categoria" etiqueta="Categoría" opciones={categorias.map((c) => [c.id, c.nombre])} vacia="Elige una" value={idCategoria} onChange={(e) => setCategoria(e.target.value)} required />
        )}
        {tipo === "Gasto" && origen?.esTarjeta && !planeado && (
          <Campo
            id="meses"
            etiqueta="A cuántos meses sin intereses (opcional)"
            ayuda={
              total && cuantos >= 2 && cuantos <= 60
                ? `${cuantos} mensualidades de ${formatearMonto(mensualidadDe(total, cuantos), moneda)}, una en cada corte. Cuenta como gasto completo el día de la compra.`
                : "Déjalo vacío si es un solo pago."
            }
            inputMode="numeric"
            autoComplete="off"
            value={meses}
            onChange={(e) => setMeses(e.target.value)}
          />
        )}
        {modo === "nuevo" && <SelectorMeta metas={datos.metas} tipo={tipo} sale={tipo === "Transferencia" ? cuenta : ""} llega={tipo === "Transferencia" ? destino : cuenta} inicial={metaInicial} />}
        {conServicio && <SelectorServicio servicios={datos.servicios} elegido={servicio} alElegir={pagar} ocurrencia={ocurrencia} setOcurrencia={setOcurrencia} />}
      </div>
      {yaContado && (
        <p className="rounded-md border border-primary/30 bg-accent/50 px-3 py-2 text-sm">
          El saldo de {yaContado.nombre} se capturó o se cuadró el {fechaLarga(yaContado.ultimoAjuste!)}. Si ese saldo ya incluía este movimiento, {corrige ? "aquí se contaría dos veces: después cuadra esa cuenta." : "no lo registres: se contaría dos veces."}
        </p>
      )}
      {tipo === "Transferencia" && llega?.tipo === "Deuda" && !corrige && !planeado && pago && <PagoDeuda deuda={llega} pago={pago} />}
      {tipo === "Ajuste" ? (
        <Campo id="notas" etiqueta="Nota" ayuda="Por qué hacía falta. Un ajuste corrige el saldo y no cuenta como ingreso ni como gasto." maxLength={1000} defaultValue={inicial?.notas} required />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectorContraparte
              prefijo="contraparte"
              etiqueta={(planeado ? { Gasto: "A quién le vas a pagar (opcional)", Ingreso: "Quién te va a pagar (opcional)", Transferencia: "Contraparte (opcional)" } : { Gasto: "A quién le pagaste (opcional)", Ingreso: "Quién te pagó (opcional)", Transferencia: "Contraparte (opcional)" })[tipo]}
              contrapartes={datos.contrapartes}
              tipos={tiposContraparte}
              inicial={inicial?.contraparte}
              nuevas={nuevas}
              setNuevas={setNuevas}
            />
            {conTarjeta && tarjetas.length > 0 && (
              <Seleccion
                id="tarjeta"
                etiqueta="Con qué tarjeta"
                opciones={tarjetas.map((t) => [t.id, t.nombre])}
                vacia="Sin tarjeta"
                value={tarjeta}
                onChange={(e) => {
                  setTarjeta(e.target.value);
                  const carga = datos.tarjetas.find((t) => t.id === e.target.value)?.productoId;
                  if (carga) setCuenta(carga);
                }}
              />
            )}
          </div>
          {tipo !== "Transferencia" &&
            (miembros.length > 1 ? (
              <Seleccion
                id="de_quien"
                etiqueta={tipo === "Gasto" ? "De quién es el gasto" : "De quién es el ingreso"}
                ayuda={dueno === COMPARTIDO ? undefined : "No importa quién pagó, sino para quién fue."}
                opciones={[...miembros.map((m): [string, string] => [m.id, m.nombre]), [COMPARTIDO, "Compartido"]]}
                vacia={dueno ? undefined : "Elige una opción"}
                value={dueno}
                onChange={(e) => setDeQuien(e.target.value)}
                required
              />
            ) : (
              <input type="hidden" name="de_quien" value={dueno} />
            ))}
          {tipo !== "Transferencia" && dueno === COMPARTIDO && (
            <RepartoMovimiento integrantes={miembros} predeterminado={datos.reparto} inicial={inicial?.reparto} hogar={hogar} titulares={origen?.titulares ?? []} moneda={moneda} />
          )}
          {tipo === "Gasto" && !planeado && <PorCobrar contrapartes={datos.contrapartes} tipos={tiposContraparte} queda={deudas.length > 0 ? hogar : null} moneda={moneda} lineas={deudas} setLineas={setDeudas} nuevas={nuevas} setNuevas={setNuevas} />}
          <Campo id="notas" etiqueta="Notas (opcional)" maxLength={1000} defaultValue={inicial?.notas} />
          <details className="group">
            <summary className="w-fit cursor-pointer text-sm text-primary underline-offset-4 hover:underline">Más contexto (opcional)</summary>
            <div className="grid gap-4 pt-4">
              {modo === "nuevo" && !elegido && <SelectorConcepto conceptos={datos.conceptos} tipo={tipo} fecha={fecha} />}
              <CamposContexto inicial={inicial} heredada={heredada} />
              {!corrige && <SelectorEtiquetas existentes={datos.etiquetas} inicial={inicial?.etiquetas} />}
            </div>
          </details>
        </>
      )}
    </div>
  );
}

/** EP-4 HU-03: lo que se debe antes y después del pago. Pagar de más se confirma (P-04). */
function PagoDeuda({ deuda, pago }: { deuda: Producto; pago: string }) {
  const queda = restarMontos(deuda.saldo, [pago]);
  const cuanto = (m: string) => `${formatearMonto(sinSigno(m), deuda.moneda)}${esNegativo(m) ? " a favor" : ""}`;
  return (
    <div className="grid gap-2 rounded-md border px-3 py-2 text-sm">
      <dl className="grid gap-1">
        {[
          ["Se debe", cuanto(deuda.saldo)],
          ["Este pago", formatearMonto(pago, deuda.moneda)],
          ["Queda", cuanto(queda)],
        ].map(([nombre, valor]) => (
          <div key={nombre} className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{nombre}</dt>
            <dd className="tabular-nums">{valor}</dd>
          </div>
        ))}
      </dl>
      {esNegativo(queda) && (
        <Casilla name="sobrepago" required>
          Pagué de más a propósito: quiero dejar saldo a favor.
        </Casilla>
      )}
    </div>
  );
}

interface Deuda {
  n: number;
  monto: string;
  inicial?: MovimientoInicial["porCobrar"][number];
}

/** EP-12 HU-03: lo que pagaste por alguien que no es del hogar. No cuenta como gasto tuyo. */
function PorCobrar({
  contrapartes,
  tipos,
  queda,
  moneda,
  lineas,
  setLineas,
  nuevas,
  setNuevas,
}: {
  contrapartes: Datos["contrapartes"];
  tipos: [string, string][];
  /** Lo que queda como gasto del hogar. */
  queda: string | null;
  moneda: Moneda;
  lineas: Deuda[];
  setLineas: (lineas: Deuda[]) => void;
  nuevas: Nuevas;
  setNuevas: (cambio: (antes: Nuevas) => Nuevas) => void;
}) {
  const agregar = () => setLineas([...lineas, { n: (lineas.at(-1)?.n ?? 0) + 1, monto: "" }]);
  return (
    <fieldset className="grid min-w-0 gap-3 rounded-lg border p-4">
      <legend className="px-1 text-sm font-medium">¿Alguien te debe una parte?</legend>
      {lineas.length === 0 && <p className="text-sm text-muted-foreground">Si pagaste por alguien que no es de tu hogar, anota cuánto te debe. Esa parte no cuenta como gasto tuyo.</p>}
      {lineas.map(({ n, monto: suyo, inicial }, i) => (
        <div key={n} role="group" aria-label={`Te deben, renglón ${i + 1}`} className="grid gap-4 border-b pb-4 sm:grid-cols-2">
          <input type="hidden" name="cxc" value={n} />
          {inicial && <input type="hidden" name={`cxc${n}_de`} value={inicial.de} />}
          <SelectorContraparte prefijo={`cxc${n}`} etiqueta="Quién te debe" contrapartes={contrapartes} tipos={tipos} inicial={inicial?.contraparte} nuevas={nuevas} setNuevas={setNuevas} />
          <Campo
            id={`cxc${n}_monto`}
            etiqueta={`Cuánto te debe (${moneda})`}
            inputMode="decimal"
            autoComplete="off"
            value={suyo}
            onChange={(e) => setLineas(lineas.map((l) => (l.n === n ? { ...l, monto: e.target.value } : l)))}
            required
          />
          <Campo id={`cxc${n}_fecha`} etiqueta="Cuándo te paga (opcional)" type="date" defaultValue={inicial?.fecha} />
          <Campo id={`cxc${n}_notas`} etiqueta="Nota (opcional)" maxLength={500} defaultValue={inicial?.notas} />
          <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => {
              setLineas(lineas.filter((l) => l.n !== n));
              setNuevas(({ [`cxc${n}`]: _, ...resto }) => resto);
            }}>
            Quitar
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="outline" size="sm" onClick={agregar}>
          {lineas.length === 0 ? "Agregar quién te debe" : "Agregar a otra persona"}
        </Button>
        {queda && (
          <output className={cn("text-sm", esNegativo(queda) ? "font-medium text-destructive" : "text-muted-foreground")}>
            {esNegativo(queda) ? "Lo que te deben es más que el gasto." : `Quedan ${formatearMonto(queda, moneda)} como gasto del hogar.`}
          </output>
        )}
      </div>
    </fieldset>
  );
}
