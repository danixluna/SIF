import { Campo } from "@/components/campo";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { destinoSeguro } from "@/lib/rutas";
import { configSupabase } from "@/lib/supabase/config";
import { entrar } from "./acciones";

export const metadata = { title: "Entrar" };

const ERRORES: Record<string, string> = {
  credenciales: "El correo o la contraseña no coinciden.",
  configuracion: "Falta configurar Supabase en este ambiente.",
};

export default async function Entrar({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { error, siguiente } = await searchParams;
  const configurado = configSupabase() !== null;
  const aviso = configurado ? ERRORES[error ?? ""] : `${ERRORES.configuracion} Ver docs/configurar-supabase.md.`;
  return (
    <main className="mx-auto grid max-w-sm gap-6 px-4 py-16">
      <h1 className="text-2xl font-semibold">Entrar a SIF</h1>
      {aviso && (
        <Alert variant="destructive">
          <AlertDescription>{aviso}</AlertDescription>
        </Alert>
      )}
      <form action={entrar} className="grid gap-4">
        <input type="hidden" name="siguiente" value={destinoSeguro(siguiente)} />
        <Campo id="correo" etiqueta="Correo" type="email" autoComplete="email" required />
        <Campo id="contrasena" etiqueta="Contraseña" type="password" autoComplete="current-password" required />
        <Button type="submit" disabled={!configurado}>
          Entrar
        </Button>
      </form>
    </main>
  );
}
