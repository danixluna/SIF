/** Nombres en pantalla de los catálogos de deudas (Domain_v0.23, Deuda). Sin dependencias del servidor. */
import type { deuda } from "@/db/generado/schema";

export type TipoDeuda = (typeof deuda.$inferSelect)["tipo"];
export type Periodicidad = NonNullable<(typeof deuda.$inferSelect)["periodicidad"]>;

export const TIPOS_DEUDA: Record<TipoDeuda, string> = {
  TarjetaCredito: "Tarjeta de crédito",
  CreditoPersonal: "Crédito personal",
  Hipotecario: "Crédito hipotecario",
  Automotriz: "Crédito automotriz",
  Nomina: "Crédito de nómina",
  Departamental: "Crédito departamental",
  Familiar: "Préstamo de un familiar",
  Amigo: "Préstamo de una amistad",
  Particular: "Préstamo de un particular",
  MSI: "Compra a meses sin intereses",
  Parcializaciones: "Compra en parcialidades",
  ComprasDiferidas: "Compra diferida",
  AdelantoNomina: "Adelanto de nómina",
  AdelantoEfectivo: "Adelanto de efectivo",
  DeudaInterna: "Deuda interna (tomada de ahorros)",
};

/** EP-4 HU-01: solo estas llevan cantidad de pagos. */
const A_PLAZO_FIJO: string[] = ["Familiar", "Amigo", "Particular", "Hipotecario", "Automotriz", "MSI"] satisfies TipoDeuda[];
export const llevaCantidadPagos = (tipo: string) => A_PLAZO_FIJO.includes(tipo);

export const PERIODICIDADES: Record<Periodicidad, string> = {
  Semanal: "Cada semana",
  Catorcenal: "Cada 14 días",
  Quincenal: "Cada quincena",
  Mensual: "Cada mes",
  Bimestral: "Cada 2 meses",
  Trimestral: "Cada 3 meses",
  Semestral: "Cada 6 meses",
  Anual: "Cada año",
};

export type Situacion = "Pendiente" | "MinimoCubierto" | "SinIntereses" | "MinimoNoCubierto";
export const SITUACIONES: Record<Situacion, string> = {
  Pendiente: "Pendiente",
  MinimoCubierto: "Mínimo cubierto",
  SinIntereses: "Sin intereses",
  MinimoNoCubierto: "Mínimo no cubierto",
};
