/** El almacén de archivos (Supabase Storage, ADR 0003), siempre con la sesión de la persona: la política de 0021 solo le deja su carpeta. */
import { ErrorSif } from "./errores";
import { clienteSupabase } from "./supabase/servidor";

const BUCKET = "adjuntos";
/** Lo que dura un enlace para ver un archivo. */
const SEGUNDOS = 60;

async function bucket() {
  const supabase = await clienteSupabase();
  if (!supabase) throw new ErrorSif("El almacén de archivos no está disponible.");
  return supabase.storage.from(BUCKET);
}

/** Registra el detalle técnico, sin la ruta ni el nombre, y devuelve el mensaje para la persona. */
function falla(que: string, error: { message: string }): ErrorSif {
  console.error(`almacén: ${que}: ${error.message}`);
  return new ErrorSif(que);
}

/** A dónde manda el navegador el archivo. Sirve una vez y para esa ruta. */
export async function permisoDeSubida(ruta: string): Promise<string> {
  const { data, error } = await (await bucket()).createSignedUploadUrl(ruta);
  if (error) throw falla("No se pudo preparar la subida del archivo. Inténtalo otra vez.", error);
  return data.signedUrl;
}

export async function archivoSubido(ruta: string): Promise<{ tipo: string; bytes: number }> {
  const { data, error } = await (await bucket()).info(ruta);
  if (error) throw falla("El archivo no terminó de subir. Inténtalo otra vez.", error);
  return { tipo: data.contentType ?? "", bytes: data.size ?? 0 };
}

export async function enlaceParaVer(ruta: string): Promise<string> {
  const { data, error } = await (await bucket()).createSignedUrl(ruta, SEGUNDOS);
  if (error) throw falla("No se pudo abrir el archivo. Inténtalo otra vez.", error);
  return data.signedUrl;
}

/** Después de quitar sus filas. Si falla, el archivo queda sin dueño en el almacén privado y nadie lo ve en SIF. */
export async function borrarArchivos(rutas: string[]): Promise<void> {
  if (rutas.length === 0) return;
  const { error } = await (await bucket()).remove(rutas);
  if (error) console.error(`almacén: no se borraron ${rutas.length} archivos: ${error.message}`);
}
