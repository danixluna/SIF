import { redirect } from "next/navigation";
import { conUsuario } from "@/lib/sesion";
import { obtenerPerfil } from "@/modules/perfil-miembros/perfil";
import { obtenerUsuario } from "@/modules/usuario/usuario";
import { FormularioPerfil } from "./formulario-perfil";

export const metadata = { title: "Configura tu perfil" };
export const dynamic = "force-dynamic"; // depende de la sesión, aunque el build no tenga Supabase

export default async function PerfilNuevo() {
  const { usuario, perfil } = await conUsuario(async (db, id) => ({ usuario: await obtenerUsuario(db, id), perfil: await obtenerPerfil(db, id) }));
  if (perfil) redirect("/perfil");
  return (
    <main className="mx-auto grid max-w-xl gap-8 px-4 py-10">
      <div>
        <h1 className="text-2xl font-semibold">Configura tu perfil financiero</h1>
        <p className="text-muted-foreground">Es el espacio donde vas a llevar las cuentas de tu hogar.</p>
      </div>
      <FormularioPerfil nombreUsuario={usuario?.nombreUsuario ?? ""} nombrePropio={usuario?.nombreParaMostrar ?? ""} />
    </main>
  );
}
