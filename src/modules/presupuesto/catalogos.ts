/** Nombres en pantalla de los catálogos del presupuesto (EP-9) y sus meses. Sin dependencias del servidor. */
import type { conceptoPresupuestal } from "@/db/generado/schema";

type Fila = typeof conceptoPresupuestal.$inferSelect;
export type TipoConcepto = Fila["tipo"];
export type Modalidad = NonNullable<Fila["modalidadDeuda"]>;

export const TIPOS_CONCEPTO: Record<TipoConcepto, string> = { GastoOperativo: "Gasto", Servicio: "Servicio", IngresoEsperado: "Ingreso", Deuda: "Pago de una deuda", AhorroProgramado: "Ahorro" };
/** Cómo se agrupan, en el orden en que se ven. */
export const GRUPOS = {
  Ingreso: { nombre: "Ingresos", tipos: ["IngresoEsperado"] },
  Gasto: { nombre: "Gastos", tipos: ["GastoOperativo", "Servicio"] },
  Deuda: { nombre: "Deudas", tipos: ["Deuda"] },
  Ahorro: { nombre: "Ahorro", tipos: ["AhorroProgramado"] },
} as const satisfies Record<string, { nombre: string; tipos: TipoConcepto[] }>;
export type Grupo = keyof typeof GRUPOS;
export const grupoDe = (tipo: TipoConcepto) => (Object.keys(GRUPOS) as Grupo[]).find((g) => (GRUPOS[g].tipos as readonly TipoConcepto[]).includes(tipo))!;

export const MODALIDADES_DEUDA: Record<Modalidad, string> = { PagoObjetivo: "Una cantidad que yo elijo", PagoMinimo: "El pago mínimo", Liquidacion: "Todo lo que se debe" };

/** El movimiento que corresponde a cada tipo de concepto. */
export const MOVIMIENTO_DE: Record<TipoConcepto, "Gasto" | "Ingreso" | "Transferencia"> = { GastoOperativo: "Gasto", Servicio: "Gasto", IngresoEsperado: "Ingreso", Deuda: "Transferencia", AhorroProgramado: "Transferencia" };

export const esPeriodo = (texto: string | undefined): texto is string => /^20\d{2}-(0[1-9]|1[0-2])$/.test(texto ?? "");
/** El mes que está `n` meses después (o antes). */
export function sumarMeses(periodo: string, n: number): string {
  const total = Number(periodo.slice(0, 4)) * 12 + Number(periodo.slice(5)) - 1 + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}
export const inicioMes = (periodo: string) => `${periodo}-01`;
export const finMes = (periodo: string) => new Date(Date.UTC(Number(periodo.slice(0, 4)), Number(periodo.slice(5)), 0)).toISOString().slice(0, 10);
/** "enero de 2027". */
export const nombreMes = (periodo: string) => new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${periodo}-01T00:00:00Z`));
export const soloMes = (periodo: string) => new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", month: "long" }).format(new Date(`${periodo}-01T00:00:00Z`));

export interface OpcionConcepto {
  id: string;
  nombre: string;
  periodo: string;
  movimiento: "Gasto" | "Ingreso" | "Transferencia";
}
/** Entre los que se puede elegir para un movimiento de ese tipo y esa fecha. */
export const conceptosPosibles = (conceptos: OpcionConcepto[], tipo: string, fecha: string) => conceptos.filter((c) => c.movimiento === tipo && c.periodo === fecha.slice(0, 7));
