export const metadata = { title: "Configuración pendiente" };

export default function ConfiguracionPendiente() {
  return (
    <main className="mx-auto grid max-w-md gap-4 px-4 py-16">
      <h1 className="text-xl font-semibold">Falta conectar la base de datos</h1>
      <p className="text-muted-foreground">
        Tu sesión funciona, pero este ambiente no tiene la variable DATABASE_URL. Los pasos están en docs/configurar-supabase.md, sección 6.
      </p>
    </main>
  );
}
