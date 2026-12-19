/** Rutas que se abren sin sesión. Todo lo demás pide iniciar sesión. */
export const RUTA_ENTRAR = "/entrar";

export function esRutaPublica(ruta: string): boolean {
  return ruta === RUTA_ENTRAR || ruta.startsWith("/auth/");
}

/** Solo rutas internas como destino después de entrar (evita redirigir a otro sitio). */
export function destinoSeguro(destino: string | null | undefined): string {
  return destino && destino.startsWith("/") && !destino.startsWith("//") && !esRutaPublica(destino) ? destino : "/";
}
