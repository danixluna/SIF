"use client";

import { useState } from "react";
import { Campo } from "@/components/campo";
import { Formulario } from "@/components/formulario";
import { Seleccion } from "@/components/seleccion";
import { SelectorContraparte } from "@/components/selector-contraparte";
import { Button } from "@/components/ui/button";
import { esNegativo, formatearMonto, leerMonto, restarMontos, type Moneda } from "@/lib/dinero";
import { fechaLarga } from "@/lib/fechas";
import { cn } from "@/lib/utils";
import { COMPARTIDO, opciones, TIPOS, type Tipo } from "@/modules/transacciones/catalogos";
import type { OpcionesMovimiento } from "@/modules/transacciones/consultas";
import { registrar } from "../acciones";
import { CamposContexto } from "../campos-contexto";

type Datos = OpcionesMovimiento;
type Producto = Datos["productos"][number];

const nombre = (p: Producto) => (p.moneda === "USD" ? `${p.nombre} (USD)` : p.nombre);
/** La categoría que se propone al transferir, según a dónde llega. Son claves de las categorías base. */
const AL_LLEGAR_A: Partial<Record<Producto["tipo"], string>> = { Apartado: "ahorro", Inversion: "inversion", Deuda: "deuda" };
const TARJETA_EN_INGRESO = ["reembolsos", "contracargos"]; // RT-02: un ingreso solo lleva tarjeta si es una devolución.

/** null mientras lo escrito no sea un monto. */
function montoONada(texto: string): string | null {
  try {
    return leerMonto(texto, "el monto");
  } catch {
    return null;
  }
}

interface Propiedades {
  datos: Datos;
  tiposContraparte: [string, string][];
  hoy: string;
}

/** El tipo, la cuenta y la fecha se conservan después de guardar, para capturar varios seguidos. */
export function FormularioMovimiento({ tipoInicial, cuentaInicial, ...resto }: Propiedades & { tipoInicial: Tipo; cuentaInicial: string }) {
  const [tipo, setTipo] = useState(tipoInicial);
  const [cuenta, setCuenta] = useState(cuentaInicial);
  const [fecha, setFecha] = useState(resto.hoy);
  const [guardados, setGuardados] = useState(0);
  return (
    <Formulario accion={registrar} boton={`Registrar ${TIPOS[tipo].toLowerCase()}`} alGuardar={() => setGuardados((n) => n + 1)}>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Qué fue</legend>
        <div className="flex flex-wrap gap-1.5">
          {opciones(TIPOS).map(([valor, etiqueta]) => (
            <label
              key={valor}
              className={cn("cursor-pointer rounded-full border px-3 py-1 text-sm hover:bg-accent has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50", tipo === valor && "border-primary bg-accent font-medium")}
            >
              <input type="radio" name="tipo" value={valor} checked={tipo === valor} onChange={() => setTipo(valor as Tipo)} className="sr-only" />
              {etiqueta}
            </label>
          ))}
        </div>
      </fieldset>
      <Campos key={`${tipo}-${guardados}`} {...resto} tipo={tipo} cuenta={cuenta} setCuenta={setCuenta} fecha={fecha} setFecha={setFecha} />
    </Formulario>
  );
}

function Campos({
  datos,
  tiposContraparte,
  hoy,
  tipo,
  cuenta,
  setCuenta,
  fecha,
  setFecha,
}: Propiedades & { tipo: Tipo; cuenta: string; setCuenta: (v: string) => void; fecha: string; setFecha: (v: string) => void }) {
  const [destino, setDestino] = useState("");
  const [categoria, setCategoria] = useState<string | null>(null);
  const [tarjeta, setTarjeta] = useState("");
  const [deQuien, setDeQuien] = useState<string | null>(null);
  const [monto, setMonto] = useState("");

  const { productos, miembros } = datos;
  const origen = productos.find((p) => p.id === cuenta);
  const llega = productos.find((p) => p.id === destino);
  const categorias = datos.categorias.filter((c) => c.aplica.includes(tipo));
  const propuesta = tipo === "Transferencia" && llega ? categorias.find((c) => c.clave === (AL_LLEGAR_A[llega.tipo] ?? "otro") && !c.nombre.includes(" › "))?.id : undefined;
  const idCategoria = categoria ?? propuesta ?? "";

  const conTarjeta = tipo === "Gasto" || (tipo === "Ingreso" && TARJETA_EN_INGRESO.includes(categorias.find((c) => c.id === idCategoria)?.clave ?? ""));
  const tarjetas = datos.tarjetas.filter((t) => !cuenta || t.productoId === cuenta);

  const pagador = origen?.titulares.length === 1 ? origen.titulares[0]! : undefined;
  const porOmision = miembros.length < 2 ? (miembros[0]?.id ?? "") : origen ? (pagador && miembros.some((m) => m.id === pagador) ? pagador : COMPARTIDO) : "";
  const dueno = deQuien ?? porOmision;
  const regla = datos.reglas.filter((r) => r.desde <= fecha).reduce<Datos["reglas"][number] | undefined>((a, r) => (!a || r.desde > a.desde ? r : a), undefined);

  const yaContado = [origen, llega].find((p) => p?.ultimoAjuste && fecha < p.ultimoAjuste);
  const lista = (ps: Producto[]) => ps.map((p): [string, string] => [p.id, nombre(p)]);
  const moneda = origen?.moneda ?? "MXN";
  const entreMonedas = tipo === "Transferencia" && origen && llega && origen.moneda !== llega.moneda;

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Seleccion
          id="cuenta"
          etiqueta={{ Gasto: "De dónde salió", Ingreso: "A dónde llegó", Transferencia: "De dónde salió", Ajuste: "Cuenta" }[tipo]}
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
          <Seleccion id="destino" etiqueta="A dónde llegó" opciones={lista(productos.filter((p) => p.id !== cuenta))} vacia="Elige una" value={destino} onChange={(e) => setDestino(e.target.value)} required />
        )}
        {tipo === "Ajuste" && (
          <Seleccion
            id="sentido"
            etiqueta="El saldo"
            opciones={[
              ["baja", "Baja"],
              ["sube", "Sube"],
            ]}
          />
        )}
        <Campo id="monto" etiqueta={`${entreMonedas ? "Cuánto salió" : "Monto"} (${moneda})`} inputMode="decimal" autoComplete="off" value={monto} onChange={(e) => setMonto(e.target.value)} required />
        {entreMonedas && (
          <Campo id="monto_destino" etiqueta={`Cuánto llegó (${llega.moneda})`} ayuda="El tipo de cambio se calcula con los dos montos." inputMode="decimal" autoComplete="off" required />
        )}
        <Campo id="fecha" etiqueta="Cuándo" type="date" value={fecha} max={hoy} onChange={(e) => setFecha(e.target.value)} required />
        {tipo !== "Ajuste" && (
          <Seleccion id="categoria" etiqueta="Categoría" opciones={categorias.map((c) => [c.id, c.nombre])} vacia="Elige una" value={idCategoria} onChange={(e) => setCategoria(e.target.value)} required />
        )}
      </div>
      {yaContado && (
        <p className="rounded-md border border-primary/30 bg-accent/50 px-3 py-2 text-sm">
          El saldo de {yaContado.nombre} se capturó o se cuadró el {fechaLarga(yaContado.ultimoAjuste!)}. Si ese saldo ya incluía este movimiento, no lo registres: se contaría dos veces.
        </p>
      )}
      {tipo === "Ajuste" ? (
        <Campo id="notas" etiqueta="Nota" ayuda="Por qué hacía falta. Un ajuste corrige el saldo y no cuenta como ingreso ni como gasto." maxLength={1000} required />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectorContraparte
              prefijo="contraparte"
              etiqueta={{ Gasto: "A quién le pagaste (opcional)", Ingreso: "Quién te pagó (opcional)", Transferencia: "Contraparte (opcional)" }[tipo]}
              contrapartes={datos.contrapartes}
              tipos={tiposContraparte}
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
                ayuda={
                  dueno !== COMPARTIDO
                    ? "No importa quién pagó, sino para quién fue."
                    : regla
                      ? `Se reparte ${regla.partes}, con la regla vigente en esa fecha.`
                      : "En esa fecha no había una regla de reparto. Agrega una en Reparto."
                }
                opciones={[...miembros.map((m): [string, string] => [m.id, m.nombre]), [COMPARTIDO, "Compartido"]]}
                vacia={dueno ? undefined : "Elige una opción"}
                value={dueno}
                onChange={(e) => setDeQuien(e.target.value)}
                required
              />
            ) : (
              <input type="hidden" name="de_quien" value={dueno} />
            ))}
          {tipo === "Gasto" && <PorCobrar contrapartes={datos.contrapartes} tipos={tiposContraparte} monto={monto} moneda={moneda} />}
          <Campo id="notas" etiqueta="Notas (opcional)" maxLength={1000} />
          <details className="group">
            <summary className="w-fit cursor-pointer text-sm text-primary underline-offset-4 hover:underline">Más contexto (opcional)</summary>
            <div className="pt-4">
              <CamposContexto />
            </div>
          </details>
        </>
      )}
    </div>
  );
}

/** EP-12 HU-03: lo que pagaste por alguien que no es del hogar. No cuenta como gasto tuyo. */
function PorCobrar({ contrapartes, tipos, monto, moneda }: { contrapartes: Datos["contrapartes"]; tipos: [string, string][]; monto: string; moneda: Moneda }) {
  const [lineas, setLineas] = useState<{ n: number; monto: string }[]>([]);
  const agregar = () => setLineas([...lineas, { n: (lineas.at(-1)?.n ?? 0) + 1, monto: "" }]);
  const total = montoONada(monto);
  const partes = lineas.map((l) => montoONada(l.monto));
  const queda = lineas.length > 0 && total && partes.every((p) => p !== null) ? restarMontos(total, partes as string[]) : null;
  return (
    <fieldset className="grid gap-3 rounded-lg border p-4">
      <legend className="px-1 text-sm font-medium">¿Alguien te debe una parte?</legend>
      {lineas.length === 0 && <p className="text-sm text-muted-foreground">Si pagaste por alguien que no es de tu hogar, anota cuánto te debe. Esa parte no cuenta como gasto tuyo.</p>}
      {lineas.map(({ n, monto: suyo }, i) => (
        <div key={n} role="group" aria-label={`Te deben, renglón ${i + 1}`} className="grid gap-4 border-b pb-4 sm:grid-cols-2">
          <input type="hidden" name="cxc" value={n} />
          <SelectorContraparte prefijo={`cxc${n}`} etiqueta="Quién te debe" contrapartes={contrapartes} tipos={tipos} />
          <Campo
            id={`cxc${n}_monto`}
            etiqueta={`Cuánto te debe (${moneda})`}
            inputMode="decimal"
            autoComplete="off"
            value={suyo}
            onChange={(e) => setLineas(lineas.map((l) => (l.n === n ? { n, monto: e.target.value } : l)))}
            required
          />
          <Campo id={`cxc${n}_fecha`} etiqueta="Cuándo te paga (opcional)" type="date" />
          <Campo id={`cxc${n}_notas`} etiqueta="Nota (opcional)" maxLength={500} />
          <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => setLineas(lineas.filter((l) => l.n !== n))}>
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
