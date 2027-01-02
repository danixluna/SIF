/** Nombres en pantalla de los catálogos de un servicio (EP-5). Sin dependencias del servidor. */
import { PERIODICIDADES } from "@/modules/deudas/catalogos";

export const TIPOS_SERVICIO = {
  Internet: "Internet",
  Telefonia: "Teléfono",
  Entretenimiento: "Entretenimiento",
  Energia: "Luz",
  Agua: "Agua",
  Gas: "Gas",
  Vivienda: "Vivienda",
  Seguros: "Seguros",
  Educacion: "Educación",
  Salud: "Salud",
  Financiero: "Financiero",
  Telecomunicaciones: "Otra telecomunicación",
  Otro: "Otro",
} as const;
export type TipoServicio = keyof typeof TIPOS_SERVICIO;
/** En la que cobra el proveedor (U-8). */
export const MONEDAS = { MXN: "Pesos (MXN)", USD: "Dólares (USD)" } as const;
export const CONTRATOS = { Indeterminado: "Sin plazo", PlazoFijo: "Por un plazo" } as const;
/** El modelo no define los valores de servicio.metodo_pago; estos los eligió SIF (U-5). */
export const METODOS_PAGO = { Manual: "Lo pago yo cada vez", Automatico: "Se cobra solo (domiciliado)" } as const;
export { PERIODICIDADES };
