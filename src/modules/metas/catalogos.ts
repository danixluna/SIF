/** Nombres en pantalla de los catálogos de una meta (EP-8). Sin dependencias del servidor. */
import type { metaFinanciera } from "@/db/generado/schema";

type Fila = typeof metaFinanciera.$inferSelect;
export type EstadoMeta = Fila["estado"];

export const ESTADOS_META: Record<EstadoMeta, string> = { Planeada: "Aún no empieza", Activa: "Activa", Pausada: "En pausa", Cumplida: "Cumplida", Cancelada: "Cancelada" };
export const PRIORIDADES: Record<Fila["prioridad"], string> = { Alta: "Alta", Media: "Media", Baja: "Baja" };
export const FUENTES: Record<Fila["fuenteFinanciamiento"], string> = {
  Cualquiera: "De donde se pueda",
  Nomina: "Nómina",
  Freelance: "Trabajo independiente",
  Rendimientos: "Rendimientos",
  Bono: "Un bono",
  IngresoExtraordinario: "Un ingreso extraordinario",
};
export const ESTRATEGIAS: Record<Fila["estrategiaAportacion"], string> = { Libre: "Cuando se pueda", Programada: "Una cantidad fija cada cierto tiempo" };
export const SENTIDOS = { Aportacion: "Es una aportación (suma)", Retiro: "Es un retiro (resta)" } as const;
export type Sentido = keyof typeof SENTIDOS;

export interface OpcionMeta {
  id: string;
  nombre: string;
  activa: boolean;
  /** A dónde va su dinero; sin él, la persona dice si suma o resta. */
  destinoId: string | null;
}

/** HU-09: la meta que se propone, si el dinero entra o sale del destino de una sola activa. */
export function metaPropuesta(metas: OpcionMeta[], ...productos: (string | undefined | null)[]): string {
  const suyas = metas.filter((m) => m.activa && m.destinoId && productos.includes(m.destinoId));
  return suyas.length === 1 ? suyas[0]!.id : "";
}

/** Las que se pueden ligar: las que no tienen destino, y las que lo tienen entre esas cuentas. */
export const metasPosibles = (metas: OpcionMeta[], ...productos: (string | undefined | null)[]) => metas.filter((m) => !m.destinoId || productos.includes(m.destinoId));
