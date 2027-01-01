/** SSL obligatorio fuera de la máquina local (Supabase), salvo que la cadena ya diga sslmode. */
export function opcionesSsl(url: string): { ssl?: "require" } {
  const { hostname, searchParams } = new URL(url);
  const local = ["localhost", "127.0.0.1", "::1"].includes(hostname);
  return local || searchParams.has("sslmode") ? {} : { ssl: "require" };
}
