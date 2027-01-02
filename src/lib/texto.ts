import { ErrorSif } from "./errores";

/** Texto obligatorio, sin espacios al inicio ni al final. */
export function obligatorio(valor: string | null | undefined, campo: string, maximo = 100): string {
  const texto = (valor ?? "").trim();
  if (!texto) throw new ErrorSif(`Falta ${campo}.`);
  if (texto.length > maximo) throw new ErrorSif(`${campo[0]!.toUpperCase()}${campo.slice(1)} puede tener hasta ${maximo} caracteres.`);
  return texto;
}

export function opcional(valor: string | null | undefined, campo: string, maximo = 100): string | null {
  return valor?.trim() ? obligatorio(valor, campo, maximo) : null;
}

/** Un número entero entre `minimo` y `maximo`. */
export function leerEntero(valor: string | undefined, campo: string, maximo: number, minimo = 1): number {
  const texto = (valor ?? "").trim();
  if (!texto) throw new ErrorSif(`Falta ${campo}.`);
  const n = /^\d{1,4}$/.test(texto) ? Number(texto) : -1;
  if (n < minimo || n > maximo) throw new ErrorSif(`Revisa ${campo}: debe ser un número del ${minimo} al ${maximo}.`);
  return n;
}

export const esUuid = (valor: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(valor);

/** Para buscar sin distinguir mayúsculas ni acentos (RT-06); igual que sif.normalizar_nombre, la ñ no es n. */
export const normalizar = (valor: string) => valor.normalize("NFD").replace(/[\u0300\u0301\u0308]/g, "").normalize("NFC").trim().toLowerCase();
