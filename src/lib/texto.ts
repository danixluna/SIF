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

export const esUuid = (valor: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(valor);
