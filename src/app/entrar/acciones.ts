"use server";

import { redirect } from "next/navigation";
import { RUTA_ENTRAR, destinoSeguro } from "@/lib/rutas";
import { clienteSupabase } from "@/lib/supabase/servidor";

/** Inicia sesión con correo y contraseña (Supabase Auth). SIF no tiene registro abierto: ver docs/configurar-supabase.md. */
export async function entrar(formulario: FormData) {
  const supabase = await clienteSupabase();
  const siguiente = destinoSeguro(String(formulario.get("siguiente") ?? ""));
  if (!supabase) redirect(`${RUTA_ENTRAR}?error=configuracion`);
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formulario.get("correo") ?? "").trim(),
    password: String(formulario.get("contrasena") ?? ""),
  });
  if (error) {
    redirect(`${RUTA_ENTRAR}?error=credenciales&siguiente=${encodeURIComponent(siguiente)}`);
  }
  redirect(siguiente);
}

export async function salir() {
  const supabase = await clienteSupabase();
  await supabase?.auth.signOut();
  redirect(RUTA_ENTRAR);
}
