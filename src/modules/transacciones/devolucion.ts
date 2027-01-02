/**
 * Reparto de la devolución de un gasto (A-2, CP-17 a CP-21): cuánto baja lo que debe cada tercero y la parte de cada miembro.
 * Sin dependencias del servidor: la pantalla lo usa para mostrar cómo queda cada parte antes de guardar, y el servidor,
 * para guardarlo. Aritmética entera, en diezmilésimas.
 */
import { aEntero, deEntero, leerMonto } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";

export const MODOS = {
  Proporcional: "A todos, en proporción",
  PrimeroTerceros: "Primero a quien te debe",
  SoloPagador: "Solo a quien pagó",
  Manual: "Yo digo cuánto a cada quien",
} as const;
export type Modo = keyof typeof MODOS;

export interface Parte {
  /** De la cuenta por cobrar o del miembro. */
  id: string;
  quien: "tercero" | "miembro";
  nombre: string;
  /** Lo que le toca hoy del gasto. */
  monto: string;
  /** Porcentaje de titularidad en la cuenta que pagó; null si no pagó. */
  pago: string | null;
}

/** Parte `total` según los pesos: suma exacta, y nadie recibe más que su peso si `total` no supera la suma de los pesos. */
function enProporcion(total: bigint, pesos: bigint[]): bigint[] {
  const suma = pesos.reduce((s, p) => s + p, 0n);
  if (suma === 0n) return pesos.map(() => 0n);
  let acumulado = 0n;
  let repartido = 0n;
  return pesos.map((p) => {
    acumulado += p;
    const hasta = (2n * total * acumulado + suma) / (2n * suma); // mitad hacia arriba
    const toca = hasta - repartido;
    repartido = hasta;
    return toca;
  });
}

/** Lo que baja cada parte, por su Id. Rechaza si el modo no alcanza o deja a alguien en negativo. */
export function repartirDevolucion(partes: Parte[], monto: string, modo: Modo, manual: Record<string, string> = {}): Record<string, string> {
  // Quien pagó va al final, para que reciba el resto del redondeo (S-2).
  const orden = [...partes].sort((a, b) => Number(a.pago !== null) - Number(b.pago !== null));
  const total = aEntero(monto);
  const suyo = orden.map((p) => aEntero(p.monto));
  const de = (quien: Parte["quien"]) => orden.map((p, i) => (p.quien === quien ? suyo[i]! : 0n));
  let bajas: bigint[];
  if (modo === "Manual") {
    bajas = orden.map((p) => (manual[p.id]?.trim() ? aEntero(leerMonto(manual[p.id]!, `lo que le baja a ${p.nombre}`)) : 0n));
    const suma = bajas.reduce((s, b) => s + b, 0n);
    if (suma !== total) throw new ErrorSif(`Lo que le baja a cada quien suma ${peso(suma)} y debe sumar ${peso(total)}.`);
  } else if (modo === "PrimeroTerceros") {
    const deTerceros = de("tercero").reduce((s, p) => s + p, 0n);
    const aTerceros = total < deTerceros ? total : deTerceros;
    const miembros = enProporcion(total - aTerceros, de("miembro"));
    bajas = enProporcion(aTerceros, de("tercero")).map((b, i) => b + miembros[i]!);
  } else if (modo === "SoloPagador") {
    const pesos = orden.map((p) => (p.pago === null ? 0n : aEntero(p.pago)));
    if (pesos.every((p) => p === 0n)) throw new ErrorSif("A quien pagó no le toca nada de este gasto. Elige otra forma de repartir la devolución.");
    bajas = enProporcion(total, pesos);
  } else {
    bajas = enProporcion(total, suyo);
  }
  const corto = orden.findIndex((_, i) => bajas[i]! > suyo[i]!);
  if (corto >= 0) {
    const { nombre } = orden[corto]!;
    throw new ErrorSif(`A ${nombre} le tocan ${peso(suyo[corto]!)} de este gasto y no le pueden bajar ${peso(bajas[corto]!)}.${modo === "Manual" ? "" : " Elige otra forma de repartir la devolución."}`);
  }
  return Object.fromEntries(orden.map((p, i) => [p.id, deEntero(bajas[i]!)]));
}

const peso = (valor: bigint) => `$${deEntero(valor).replace(/00$/, "")}`;
