import { ErrorSif } from "./errores";

/** Fechas de negocio: texto AAAA-MM-DD en hora de America/Mexico_City (RT-04). */
const ZONA = "America/Mexico_City";

export function hoy(ahora: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat("en-US", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(ahora);
  const de = (tipo: string) => partes.find((p) => p.type === tipo)!.value;
  return `${de("year")}-${de("month")}-${de("day")}`;
}

export function esFecha(texto: string): boolean {
  if (!/^(19|20)\d{2}-\d{2}-\d{2}$/.test(texto)) return false;
  const fecha = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto;
}

/** Fecha de algo que ya pasó: válida y no posterior a hoy. */
export function exigirFechaPasada(fecha: string, hoyEs: string): string {
  if (!esFecha(fecha)) throw new ErrorSif("La fecha no es válida.");
  if (fecha > hoyEs) throw new ErrorSif("La fecha no puede ser posterior a hoy.");
  return fecha;
}

/** Fecha de algo que se espera: válida y no anterior a hoy. */
export function exigirFechaFutura(fecha: string, hoyEs: string): string {
  if (!esFecha(fecha)) throw new ErrorSif("La fecha no es válida.");
  if (fecha < hoyEs) throw new ErrorSif("Esa fecha ya pasó. Si el movimiento ya ocurrió, regístralo como algo que ya pasó.");
  return fecha;
}

/** "10 de marzo de 2027". */
export function fechaLarga(fecha: string): string {
  return new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", dateStyle: "long" }).format(new Date(`${fecha}T00:00:00Z`));
}

/** "10 mar 2027", para listas. */
export function fechaCorta(fecha: string): string {
  return new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(new Date(`${fecha}T00:00:00Z`));
}

/** Una marca de tiempo técnica (UTC) en la hora de la persona. */
export function fechaHora(marca: string): string {
  return new Intl.DateTimeFormat("es-MX", { timeZone: ZONA, dateStyle: "medium", timeStyle: "short" }).format(new Date(marca));
}
