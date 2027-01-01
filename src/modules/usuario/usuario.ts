/** Usuario (EP-1 HU-01 a HU-03). Su fila nace con la cuenta de Supabase Auth (ADR 0009). */
import { eq } from "drizzle-orm";
import { usuario } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { opcional } from "@/lib/texto";

export async function obtenerUsuario(db: Db, usuarioId: string) {
  const [fila] = await db.select().from(usuario).where(eq(usuario.id, usuarioId));
  return fila ?? null;
}

/** HU-02: solo cambia el Nombre Para Mostrar; el nombre de usuario no es editable (SIFU1). */
export async function editarNombreParaMostrar(db: Db, usuarioId: string, nombre: string): Promise<void> {
  await db.update(usuario).set({ nombreParaMostrar: opcional(nombre, "tu nombre para mostrar") }).where(eq(usuario.id, usuarioId));
}
