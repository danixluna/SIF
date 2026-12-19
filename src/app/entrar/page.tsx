import { configSupabase } from "@/lib/supabase/config";
import { destinoSeguro } from "@/lib/rutas";
import { entrar } from "./acciones";

const ERRORES: Record<string, string> = {
  credenciales: "El correo o la contraseña no coinciden.",
  configuracion: "Falta configurar Supabase en este ambiente.",
};

export default async function Entrar({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { error, siguiente } = await searchParams;
  const configurado = configSupabase() !== null;
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: "2rem", maxWidth: 360 }}>
      <h1>Entrar a SIF</h1>
      {!configurado && <p role="alert">{ERRORES.configuracion} Ver docs/configurar-supabase.md.</p>}
      {error && ERRORES[error] && configurado && <p role="alert">{ERRORES[error]}</p>}
      <form action={entrar} style={{ display: "grid", gap: "0.75rem" }}>
        <input type="hidden" name="siguiente" value={destinoSeguro(siguiente)} />
        <label>
          Correo
          <input name="correo" type="email" autoComplete="email" required style={{ display: "block", width: "100%" }} />
        </label>
        <label>
          Contraseña
          <input name="contrasena" type="password" autoComplete="current-password" required style={{ display: "block", width: "100%" }} />
        </label>
        <button type="submit" disabled={!configurado}>Entrar</button>
      </form>
    </main>
  );
}
