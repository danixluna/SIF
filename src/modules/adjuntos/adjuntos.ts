/**
 * Archivos adjuntos de un movimiento (EP-10 HU-13, ADR 0003): la fila va en la base y el archivo en Supabase Storage.
 * Aquí, las reglas y las filas; src/lib/almacen.ts habla con el almacén. El navegador sube el archivo directo, con un permiso de un solo
 * uso para esa ruta, porque una acción del servidor no recibe archivos tan grandes.
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { adjunto, transaccion } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { ErrorSif } from "@/lib/errores";
import { esUuid, obligatorio } from "@/lib/texto";
import { MAXIMO_BYTES, MAXIMO_POR_MOVIMIENTO, TIPOS_ARCHIVO } from "./catalogos";

export interface Adjunto {
  id: string;
  nombre: string;
  tipo: string;
  bytes: number;
}

export async function adjuntosDe(db: Db, perfilId: string, transaccionId: string): Promise<Adjunto[]> {
  return db
    .select({ id: adjunto.id, nombre: adjunto.nombreArchivo, tipo: adjunto.tipoContenido, bytes: adjunto.tamanoBytes })
    .from(adjunto)
    .where(and(eq(adjunto.perfilId, perfilId), eq(adjunto.transaccionId, transaccionId)))
    .orderBy(adjunto.fechaCarga, adjunto.id);
}

/** Un nombre que sirve en una ruta: el almacén no acepta acentos ni otros signos. El original se guarda en la fila. */
const paraRuta = (nombre: string) => nombre.normalize("NFD").replace(/[^\w.-]+/g, "_").slice(-80);

function revisar(archivo: { tipo: string; bytes: number }) {
  if (!Object.hasOwn(TIPOS_ARCHIVO, archivo.tipo)) throw new ErrorSif("Solo se adjuntan imágenes (JPG, PNG, HEIC o WEBP) y archivos PDF.");
  if (archivo.bytes > MAXIMO_BYTES) throw new ErrorSif("El archivo pesa más de 10 MB. Usa una versión más ligera.");
  if (archivo.bytes < 1) throw new ErrorSif("El archivo está vacío.");
}

/** Antes de subirlo: valida y da la ruta donde va. */
export async function prepararAdjunto(db: Db, perfilId: string, transaccionId: string, archivo: { nombre: string; tipo: string; bytes: number }): Promise<string> {
  revisar(archivo);
  const nombre = obligatorio(archivo.nombre, "el nombre del archivo", 200);
  const suya = and(eq(transaccion.perfilId, perfilId), eq(transaccion.id, transaccionId));
  if (!esUuid(transaccionId) || (await db.$count(transaccion, suya)) === 0) throw new ErrorSif("Ese movimiento no existe en tu perfil.");
  if ((await db.$count(adjunto, and(eq(adjunto.perfilId, perfilId), eq(adjunto.transaccionId, transaccionId)))) >= MAXIMO_POR_MOVIMIENTO)
    throw new ErrorSif(`Un movimiento puede llevar hasta ${MAXIMO_POR_MOVIMIENTO} archivos.`);
  return `${perfilId}/${transaccionId}/${randomUUID()}-${paraRuta(nombre)}`;
}

/** Cuando ya está en el almacén; `archivo` es lo que dice el almacén, no el navegador. */
export async function guardarAdjunto(db: Db, perfilId: string, transaccionId: string, ruta: string, nombre: string, archivo: { tipo: string; bytes: number }): Promise<void> {
  const [carpeta, movimiento, objeto] = ruta.split("/");
  const id = objeto?.slice(0, 36) ?? "";
  if (carpeta !== perfilId || movimiento !== transaccionId || !esUuid(id) || ruta.split("/").length !== 3) throw new ErrorSif("Ese archivo no es de este movimiento.");
  revisar(archivo);
  await db
    .insert(adjunto)
    .values({ id, perfilId, transaccionId, nombreArchivo: obligatorio(nombre, "el nombre del archivo", 200), tipoContenido: archivo.tipo, tamanoBytes: archivo.bytes, rutaAlmacenamiento: ruta })
    .onConflictDoNothing();
}

const suyo = (perfilId: string, id: string) => and(eq(adjunto.perfilId, perfilId), eq(adjunto.id, id));

export async function rutaDe(db: Db, perfilId: string, id: string): Promise<{ ruta: string; nombre: string } | null> {
  const [fila] = esUuid(id) ? await db.select({ ruta: adjunto.rutaAlmacenamiento, nombre: adjunto.nombreArchivo }).from(adjunto).where(suyo(perfilId, id)) : [];
  return fila ?? null;
}

/** Quita la fila y devuelve la ruta, para borrar el archivo. */
export async function quitarAdjunto(db: Db, perfilId: string, id: string): Promise<string> {
  const [fila] = esUuid(id) ? await db.delete(adjunto).where(suyo(perfilId, id)).returning({ ruta: adjunto.rutaAlmacenamiento }) : [];
  if (!fila) throw new ErrorSif("Ese archivo ya no está.");
  return fila.ruta;
}
