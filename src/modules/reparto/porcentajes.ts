/**
 * Porcentajes de un reparto (C2, D7). Viajan como texto con hasta 2 decimales y se calculan
 * en centésimas enteras, nunca con decimales de JavaScript. Sin dependencias del servidor: lo usa también el formulario.
 */
import { aEntero, deEntero } from "@/lib/dinero";

export interface Integrante {
  id: string;
  principal: boolean;
}

/** Centésimas de un porcentaje ("33.34" → 3334), o null si no es un porcentaje válido de 0 a 100. */
export function aCentesimas(texto: string): number | null {
  const partes = /^(\d{1,3}|(?=\.\d))(?:\.(\d{0,2}))?$/.exec(texto.trim()); // ".5" vale 0.5
  if (!partes) return null;
  const valor = Number(partes[1]) * 100 + Number((partes[2] ?? "").padEnd(2, "0"));
  return valor <= 10_000 ? valor : null;
}

export function deCentesimas(valor: number): string {
  return `${Math.floor(valor / 100)}.${String(valor % 100).padStart(2, "0")}`;
}

/** Partes iguales: ROUND(100 / n, 2) y el residuo al Principal (tres miembros: 33.34 / 33.33 / 33.33). */
export function partesIguales(integrantes: Integrante[]): Record<string, string> {
  const n = integrantes.length;
  if (n === 0) return {};
  let parte = Math.round(10_000 / n);
  if (parte * (n - 1) > 10_000) parte = Math.floor(10_000 / n); // el residuo del Principal nunca es negativo
  const residuo = 10_000 - parte * (n - 1);
  return Object.fromEntries(integrantes.map((i) => [i.id, deCentesimas(i.principal ? residuo : parte)]));
}

/**
 * Cuánto le toca a cada quien de `total` según sus pesos, con la misma regla que vw_transaccion_parte_miembro (S-2):
 * se redondea a 4 decimales mitad hacia arriba y el resto va a `resto`. Para mostrarlo antes de guardar.
 */
export function repartir(total: string, pesos: { id: string; peso: bigint }[], resto: string): Record<string, string> {
  const suma = pesos.reduce((s, p) => s + p.peso, 0n);
  if (suma === 0n) return {};
  const entero = aEntero(total);
  const partes = new Map(pesos.map((p) => [p.id, (2n * entero * p.peso + suma) / (2n * suma)]));
  const sobra = entero - [...partes.values()].reduce((s, p) => s + p, 0n);
  const quien = pesos.some((p) => p.id === resto && p.peso > 0n) ? resto : pesos.find((p) => p.peso > 0n)!.id;
  partes.set(quien, partes.get(quien)! + sobra);
  return Object.fromEntries([...partes].map(([id, p]) => [id, deEntero(p)]));
}
