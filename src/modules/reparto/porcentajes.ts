/**
 * Porcentajes de una regla de reparto (C2, D7). Viajan como texto con hasta 2 decimales y se calculan
 * en centésimas enteras, nunca con decimales de JavaScript. Sin dependencias del servidor: lo usa también el formulario.
 */
export interface Integrante {
  id: string;
  principal: boolean;
}

/** Centésimas de un porcentaje ("33.34" → 3334), o null si no es un porcentaje válido de 0 a 100. */
export function aCentesimas(texto: string): number | null {
  const partes = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(texto.trim());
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
