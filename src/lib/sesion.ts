/** La persona de la petición y su perfil, para páginas y acciones del servidor (ADR 0009). */
import { redirect } from "next/navigation";
import { cache } from "react";
import { baseDeDatos, hayBase } from "@/db/servidor";
import { comoUsuario } from "@/db/sesion";
import type { Db } from "@/db/tipos";
import { obtenerPerfil } from "@/modules/perfil-miembros/perfil";
import { RUTA_ENTRAR } from "./rutas";
import { clienteSupabase } from "./supabase/servidor";

export type Perfil = NonNullable<Awaited<ReturnType<typeof obtenerPerfil>>>;

/** Id del usuario según Supabase, nunca según el navegador. Una vez por petición. */
export const exigirUsuario = cache(async (): Promise<string> => {
  const supabase = await clienteSupabase();
  const usuario = supabase && (await supabase.auth.getUser()).data.user;
  if (!usuario) redirect(RUTA_ENTRAR);
  if (!hayBase()) redirect("/configuracion-pendiente");
  return usuario.id;
});

export async function conUsuario<T>(fn: (db: Db, usuarioId: string) => Promise<T>): Promise<T> {
  const usuarioId = await exigirUsuario();
  return comoUsuario(baseDeDatos(), usuarioId, (db) => fn(db, usuarioId));
}

/** Igual que conUsuario, con su perfil. Sin perfil, manda a configurarlo (EP-1 HU-01 y HU-04). */
export async function conPerfil<T>(fn: (db: Db, perfil: Perfil) => Promise<T>): Promise<T> {
  const resultado = await conUsuario(async (db, usuarioId) => {
    const perfil = await obtenerPerfil(db, usuarioId);
    return perfil ? { valor: await fn(db, perfil) } : null;
  });
  if (!resultado) redirect("/perfil/nuevo");
  return resultado.valor;
}
