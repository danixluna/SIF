/** Lo que se puede adjuntar (ADR 0003). El bucket tiene los mismos límites (0021). Sin dependencias del servidor. */
export const MAXIMO_BYTES = 10 * 1024 * 1024;
export const MAXIMO_POR_MOVIMIENTO = 10;
export const TIPOS_ARCHIVO = {
  "application/pdf": "PDF",
  "image/jpeg": "Imagen",
  "image/png": "Imagen",
  "image/heic": "Imagen",
  "image/heif": "Imagen",
  "image/webp": "Imagen",
} as const;
