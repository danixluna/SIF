/**
 * Configuración pública de Supabase (va al navegador). Si falta, la app avisa en lugar de fallar,
 * para que el build y la CI funcionen sin un proyecto de Supabase.
 * La llave de servicio (SUPABASE_SERVICE_ROLE_KEY) nunca se lee aquí.
 */
export function configSupabase(): { url: string; llaveAnonima: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // Supabase llama "publishable" a la llave pública nueva (sb_publishable_…) y "anon" a la anterior; sirven igual.
  const llaveAnonima = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && llaveAnonima ? { url, llaveAnonima } : null;
}
