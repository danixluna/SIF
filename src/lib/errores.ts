/** Un rechazo con un mensaje para la persona. Las acciones del servidor lo muestran en el formulario. */
export class ErrorSif extends Error {
  override name = "ErrorSif";
}

export interface ErrorBase {
  code?: string;
  message?: string;
  detail?: string;
  constraint_name?: string;
}

/** El error de PostgreSQL: Drizzle envuelve el del controlador en `cause`. */
export function errorDeBase(error: unknown): ErrorBase {
  return ((error as { cause?: unknown })?.cause ?? error ?? {}) as ErrorBase;
}
