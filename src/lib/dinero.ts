/** Montos como texto: se guardan con 4 decimales y se muestran con 2 (RT-04). Nunca pasan por number. */
import { ErrorSif } from "./errores";

export type Moneda = "MXN" | "USD";

/** Lo que escribió la persona ("$1,234.50") como texto para la base ("1234.50"). Las comas solo valen como miles. */
export function leerMonto(valor: string, campo: string, { negativo = false, decimales = 4 } = {}): string {
  const texto = valor.trim().replace(/^([-−]?)\s*\$?\s*/, (_, signo: string) => (signo ? "-" : ""));
  if (!texto) throw new ErrorSif(`Falta ${campo}.`);
  const partes = /^(-?)(\d{1,3}(?:,\d{3})+|\d+|(?=\.\d))(?:\.(\d*))?$/.exec(texto); // ".08" vale 0.08
  const enteros = partes && (partes[2]!.replaceAll(",", "") || "0");
  if (!partes || enteros!.length > 12) throw new ErrorSif(`Revisa ${campo}: escribe solo números, por ejemplo 1,234.50.`);
  if ((partes[3]?.length ?? 0) > decimales) throw new ErrorSif(`Revisa ${campo}: puede llevar hasta ${decimales} decimales.`);
  if (partes[1] && !negativo) throw new ErrorSif(`Revisa ${campo}: no puede ser negativo.`);
  return `${partes[1]}${enteros}${partes[3] ? `.${partes[3]}` : ""}`;
}

/** Para leer mientras se escribe: null si aún no es un monto. */
export function montoONada(texto: string): string | null {
  try {
    return leerMonto(texto, "el monto");
  } catch {
    return null;
  }
}

export const esCero = (monto: string) => /^-?0*(\.0*)?$/.test(monto);
export const esNegativo = (monto: string) => monto.startsWith("-") && !esCero(monto);
export const sinSigno = (monto: string) => monto.replace(/^-/, "");

const DOS_DECIMALES = new Intl.NumberFormat("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "never" });

/** "-1234.5000" → "−$1,234.50 MXN". Intl lee el texto exacto y redondea mitad hacia arriba. */
export function formatearMonto(monto: string, moneda: Moneda): string {
  const cifra = DOS_DECIMALES.format(monto as `${number}`);
  return `${esNegativo(monto) && cifra !== "0.00" ? "−" : ""}$${cifra} ${moneda}`;
}

const ESCALA = 10_000n;
/** "12.5" → 125000n: el monto en diezmilésimas, para calcular exacto. */
export const aEntero = (monto: string) => {
  const [enteros, decimales = ""] = sinSigno(monto).split(".");
  const valor = BigInt(enteros || "0") * ESCALA + BigInt(decimales.padEnd(4, "0"));
  return monto.startsWith("-") ? -valor : valor;
};

export function deEntero(valor: bigint): string {
  const abs = valor < 0n ? -valor : valor;
  return `${valor < 0n ? "-" : ""}${abs / ESCALA}.${String(abs % ESCALA).padStart(4, "0")}`;
}

/** total − partes, exacto a 4 decimales. Para avisar mientras se captura; lo que se guarda lo calcula la base. */
export function restarMontos(total: string, partes: string[]): string {
  return deEntero(partes.reduce((s, p) => s - aEntero(p), aEntero(total)));
}

/** Lo de cada mensualidad, en centavos y mitad hacia arriba; igual que sif.monto_mensualidad, donde la última lleva la diferencia. Para avisar mientras se captura. */
export function mensualidadDe(total: string, meses: number): string {
  const entre = BigInt(meses) * 100n;
  return deEntero(((aEntero(total) + entre / 2n) / entre) * 100n);
}

const MILLON = 1_000_000n;
/** El mismo monto en la otra moneda, en centavos y mitad hacia arriba (RT-04). null si no llega a un centavo. Es un estimado: lo que salió se captura. */
export function estimarEnOtra(monto: string, moneda: Moneda, mxnPorUsd: string): string | null {
  const [enteros, decimales = ""] = mxnPorUsd.split(".");
  const tasa = BigInt(enteros || "0") * MILLON + BigInt(decimales.slice(0, 6).padEnd(6, "0"));
  if (tasa <= 0n) return null;
  const [num, den] = moneda === "USD" ? [aEntero(monto) * tasa, MILLON * 100n] : [aEntero(monto) * MILLON, tasa * 100n];
  const centavos = (num + den / 2n) / den;
  return centavos > 0n ? paraCampo(deEntero(centavos * 100n)) : null;
}

/** Los pesos por dólar que resultan de dos montos (P-01), con hasta 4 decimales. null si no se puede calcular. Para avisar mientras se captura. */
export function pesosPorDolar(mxn: string, usd: string): string | null {
  const [m, u] = [aEntero(mxn), aEntero(usd)];
  return m > 0n && u > 0n ? sinCeros(deEntero((m * ESCALA + u / 2n) / u)) : null;
}
/** "17.500000" → "17.5", para mostrar un tipo de cambio. */
export const sinCeros = (valor: string) => valor.replace(/\.?0+$/, "");

/** "300.0000" → "300.00", para proponer un monto en un campo sin perder decimales. */
export const paraCampo = (monto: string) => monto.replace(/(\.\d\d)00$/, "$1");
