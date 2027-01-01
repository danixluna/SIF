/**
 * Categorías (EP-1 HU-08 a HU-10). Los dos niveles, el "aplica a" heredado y los nombres repetidos los cuida
 * la base (SIFK1, SIFK2, ux_categoria_nombre). Una categoría base se puede renombrar: las reglas usan su clave (0011).
 */
import { and, eq, sql } from "drizzle-orm";
import { categoria } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { ErrorSif } from "@/lib/errores";
import { obligatorio } from "@/lib/texto";

export type Categoria = typeof categoria.$inferSelect;
export interface CategoriaConHijas extends Categoria {
  hijas: Categoria[];
}

const delPerfil = (perfilId: string, id: string) => and(eq(categoria.perfilId, perfilId), eq(categoria.id, id));

/** HU-08: árbol de dos niveles, por nombre. Incluye las inactivas; la pantalla decide si las muestra. */
export async function arbolCategorias(db: Db, perfilId: string): Promise<CategoriaConHijas[]> {
  const filas = await db.select().from(categoria).where(eq(categoria.perfilId, perfilId)).orderBy(categoria.nombreNormalizado);
  return filas.filter((c) => !c.categoriaPadreId).map((c) => ({ ...c, hijas: filas.filter((h) => h.categoriaPadreId === c.id) }));
}

async function obtener(db: Db, perfilId: string, id: string): Promise<Categoria> {
  const [fila] = await db.select().from(categoria).where(delPerfil(perfilId, id)).for("update");
  if (!fila) throw new ErrorSif("Esa categoría no existe en tu perfil.");
  return fila;
}

export interface NuevaCategoria {
  nombre: string;
  padreId?: string;
  ingreso: boolean;
  gasto: boolean;
  transferencia: boolean;
}

/** HU-09. */
export async function crearCategoria(db: Db, perfilId: string, datos: NuevaCategoria): Promise<void> {
  const nombre = obligatorio(datos.nombre, "el nombre", 60);
  if (!datos.ingreso && !datos.gasto && !datos.transferencia) throw new ErrorSif("Elige al menos un tipo de movimiento al que aplica.");
  if (datos.padreId) {
    const padre = await obtener(db, perfilId, datos.padreId);
    if (padre.estado !== "Activo") throw new ErrorSif(`La categoría ${padre.nombre} está inactiva. Reactívala antes de agregarle subcategorías.`);
  }
  await db.insert(categoria).values({
    perfilId,
    nombre,
    categoriaPadreId: datos.padreId || null,
    aplicaIngreso: datos.ingreso,
    aplicaGasto: datos.gasto,
    aplicaTransferencia: datos.transferencia,
  });
}

/** HU-10: las transacciones siguen apuntando a la misma categoría. */
export async function renombrarCategoria(db: Db, perfilId: string, id: string, nombre: string): Promise<void> {
  await obtener(db, perfilId, id);
  await db.update(categoria).set({ nombre: obligatorio(nombre, "el nombre", 60) }).where(delPerfil(perfilId, id));
}

/** HU-10: nunca borra; al desactivar una categoría se desactivan también sus subcategorías. */
export async function desactivarCategoria(db: Db, perfilId: string, id: string): Promise<void> {
  await obtener(db, perfilId, id);
  await db
    .update(categoria)
    .set({ estado: "Inactivo" })
    .where(and(eq(categoria.perfilId, perfilId), eq(categoria.estado, "Activo"), sql`(${categoria.id} = ${id} OR ${categoria.categoriaPadreId} = ${id})`));
}

/** HU-10: reactiva solo esta; sus subcategorías se reactivan una por una. */
export async function reactivarCategoria(db: Db, perfilId: string, id: string): Promise<void> {
  const actual = await obtener(db, perfilId, id);
  if (actual.categoriaPadreId) {
    const padre = await obtener(db, perfilId, actual.categoriaPadreId);
    if (padre.estado !== "Activo") throw new ErrorSif(`Primero reactiva la categoría ${padre.nombre}.`);
  }
  await db.update(categoria).set({ estado: "Activo" }).where(delPerfil(perfilId, id));
}
