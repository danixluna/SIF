import { redirect } from "next/navigation";
import { RUTA_ENTRAR } from "@/lib/rutas";
import { clienteSupabase } from "@/lib/supabase/servidor";
import { salir } from "./entrar/acciones";

export const dynamic = "force-dynamic";

export default async function Inicio() {
  const supabase = await clienteSupabase();
  if (!supabase) redirect(RUTA_ENTRAR);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(RUTA_ENTRAR);

  // Con la RLS, la persona solo ve su propio perfil (docs/adr/0006).
  const { data: perfiles } = await supabase.from("perfil_financiero").select("id, nombre");
  const perfil = perfiles?.[0];

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: "2rem", maxWidth: 640 }}>
      <h1>SIF</h1>
      <p>Sesión iniciada como {user.email}.</p>
      <p>{perfil ? `Perfil: ${perfil.nombre}.` : "Todavía no tienes perfil financiero; se configura en el Sprint 1 (EP-1)."}</p>
      <form action={salir}>
        <button type="submit">Salir</button>
      </form>
    </main>
  );
}
