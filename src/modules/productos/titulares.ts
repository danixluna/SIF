/** Titulares de un producto (D1): Individual, una persona al 100 %; Mancomunada, dos o más que suman 100 %. */
import { and, eq, sql } from "drizzle-orm";
import { miembro, producto, productoTitular } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { ErrorSif } from "@/lib/errores";
import { aCentesimas, deCentesimas } from "@/modules/reparto/porcentajes";

/** `porcentajes` lleva a cada titular por su Id; quien va en 0 no es titular. */
export async function prepararTitulares(db: Db, perfilId: string, porcentajes: Record<string, string>) {
  // FOR SHARE: nadie desactiva a un titular mientras se guarda el producto.
  const activos = await db
    .select({ id: miembro.id, nombre: miembro.nombre })
    .from(miembro)
    .where(and(eq(miembro.perfilId, perfilId), eq(miembro.estado, "Activo")))
    .for("share");
  let suma = 0;
  const filas: { miembroId: string; porcentaje: string }[] = [];
  for (const [id, texto] of Object.entries(porcentajes)) {
    const m = activos.find((a) => a.id === id);
    if (!m) throw new ErrorSif("Los titulares deben ser miembros activos de tu perfil.");
    const valor = aCentesimas(texto);
    if (valor === null) throw new ErrorSif(`El porcentaje de ${m.nombre} debe ir de 0 a 100, con hasta 2 decimales.`);
    suma += valor;
    if (valor > 0) filas.push({ miembroId: id, porcentaje: deCentesimas(valor) });
  }
  if (filas.length === 0) throw new ErrorSif("Elige de quién es.");
  if (suma !== 10_000) throw new ErrorSif(`Los porcentajes suman ${deCentesimas(suma)} % y deben sumar 100 %.`);
  return { titularidad: filas.length === 1 ? ("Individual" as const) : ("Mancomunada" as const), filas };
}

export async function guardarTitulares(db: Db, perfilId: string, productoId: string, filas: { miembroId: string; porcentaje: string }[]): Promise<void> {
  await db.delete(productoTitular).where(and(eq(productoTitular.perfilId, perfilId), eq(productoTitular.productoId, productoId)));
  await db.insert(productoTitular).values(filas.map((f) => ({ ...f, perfilId, productoId })));
}

/** EP-3 HU-02: corrige un error de captura, sin vigencia; queda en la bitácora (P-15). Un apartado hereda la titularidad de su cuenta. */
export async function cambiarTitulares(db: Db, perfilId: string, productoId: string, porcentajes: Record<string, string>): Promise<void> {
  const { titularidad, filas } = await prepararTitulares(db, perfilId, porcentajes);
  const actuales = await db
    .select({ miembroId: productoTitular.miembroId, porcentaje: productoTitular.porcentaje })
    .from(productoTitular)
    .where(and(eq(productoTitular.perfilId, perfilId), eq(productoTitular.productoId, productoId)));
  const firma = (t: typeof filas) => t.map((f) => `${f.miembroId}:${f.porcentaje}`).sort().join();
  if (firma(actuales) === firma(filas)) return; // sin cambios no se reemplazan, para no ensuciar la bitácora
  await db
    .update(producto)
    .set({ titularidad })
    .where(and(eq(producto.perfilId, perfilId), sql`(${producto.id} = ${productoId} OR ${producto.id} IN (SELECT a.id FROM apartado a WHERE a.perfil_id = ${perfilId} AND a.cuenta_padre_id = ${productoId}))`));
  await guardarTitulares(db, perfilId, productoId, filas);
}

/** Los de un producto, el Principal primero. */
export async function titularesDe(db: Db, perfilId: string, productoId: string) {
  return db
    .select({ id: miembro.id, nombre: miembro.nombre, porcentaje: productoTitular.porcentaje })
    .from(productoTitular)
    .innerJoin(miembro, and(eq(miembro.perfilId, productoTitular.perfilId), eq(miembro.id, productoTitular.miembroId)))
    .where(and(eq(productoTitular.perfilId, perfilId), eq(productoTitular.productoId, productoId)))
    .orderBy(miembro.rol, miembro.nombre);
}
