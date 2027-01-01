/** Nombres en pantalla de los catálogos de una transacción (Domain_v0.22, Contexto Financiero). Sin dependencias del servidor. */
export const TIPOS = { Gasto: "Gasto", Ingreso: "Ingreso", Transferencia: "Transferencia", Ajuste: "Ajuste" } as const;
export type Tipo = keyof typeof TIPOS;
export const ESTADOS = { Confirmada: "Confirmada", Planeada: "Planeada", Anulada: "Anulada" } as const;
export const AMBITOS = { Individual: "De una persona", Compartido: "Compartido" } as const;
export const MOTIVOS = {
  NecesidadBasica: "Necesidad básica",
  Trabajo: "Trabajo",
  Salud: "Salud",
  Educacion: "Educación",
  CompromisoFinanciero: "Compromiso financiero",
  Mantenimiento: "Mantenimiento",
  Emergencia: "Emergencia",
  Entretenimiento: "Entretenimiento",
  Impulso: "Impulso",
  Social: "Social",
  Inversion: "Inversión",
  Otro: "Otro",
} as const;
export const DECISIONES = { Planeada: "Planeada", Reactiva: "Reactiva (surgió de pronto)", Impulsiva: "Impulsiva" } as const;
export const NECESIDADES = { Vital: "Vital", Importante: "Importante", Conveniente: "Conveniente", Prescindible: "Prescindible" } as const;
export const RESULTADOS = {
  ResolverProblema: "Resolver un problema",
  CumplirObligacion: "Cumplir una obligación",
  GenerarIngreso: "Generar ingreso",
  Ahorrar: "Ahorrar",
  Invertir: "Invertir",
  Disfrutar: "Disfrutar",
  Otro: "Otro",
} as const;
/** HU-08: por ahora, lo único con lo que se liga un movimiento es lo que te deben. */
export const VINCULOS = { porCobrar: "Con algo por cobrar", cobro: "Cobro de lo que te deben" } as const;

/** "De quién es": en lugar del Id de un miembro, entre todos con la regla de reparto (HU-11). */
export const COMPARTIDO = "compartido";

export const opciones = (catalogo: Record<string, string>) => Object.entries(catalogo) as [string, string][];
