import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { configSupabase } from "./config";

/**
 * Cliente de Supabase para componentes del servidor y acciones del servidor, con la sesión de la persona.
 * Usa la llave anónima: lo que ve depende de la RLS (docs/adr/0006). Se crea uno por petición.
 */
export async function clienteSupabase() {
  const config = configSupabase();
  if (!config) return null;
  const almacen = await cookies();
  return createServerClient(config.url, config.llaveAnonima, {
    cookies: {
      getAll: () => almacen.getAll(),
      setAll: (porGuardar) => {
        try {
          for (const { name, value, options } of porGuardar) almacen.set(name, value, options);
        } catch {
          // En un componente del servidor no se pueden escribir cookies; el proxy ya renovó la sesión.
        }
      },
    },
  });
}
