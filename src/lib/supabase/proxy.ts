import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { RUTA_ENTRAR, esRutaPublica } from "../rutas";
import { configSupabase } from "./config";

/**
 * Renueva la sesión de Supabase en cada petición y manda a /entrar a quien no la tenga.
 * Sigue el patrón de @supabase/ssr: las cookies que escribe Supabase pasan a la respuesta,
 * junto con los encabezados que evitan guardarla en caché.
 */
export async function actualizarSesion(peticion: NextRequest) {
  const config = configSupabase();
  if (!config) return NextResponse.next({ request: peticion }); // sin Supabase configurado, la página lo avisa

  let respuesta = NextResponse.next({ request: peticion });
  const supabase = createServerClient(config.url, config.llaveAnonima, {
    cookies: {
      getAll: () => peticion.cookies.getAll(),
      setAll: (porGuardar, encabezados) => {
        for (const { name, value } of porGuardar) peticion.cookies.set(name, value);
        respuesta = NextResponse.next({ request: peticion });
        for (const { name, value, options } of porGuardar) respuesta.cookies.set(name, value, options);
        for (const [clave, valor] of Object.entries(encabezados ?? {})) respuesta.headers.set(clave, valor);
      },
    },
  });

  // getUser valida el token con Supabase; no confiar solo en la cookie.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const ruta = peticion.nextUrl.pathname;
  if (!user && !esRutaPublica(ruta)) {
    const destino = peticion.nextUrl.clone();
    destino.pathname = RUTA_ENTRAR;
    destino.search = "";
    destino.searchParams.set("siguiente", ruta + peticion.nextUrl.search);
    return NextResponse.redirect(destino);
  }
  return respuesta;
}
