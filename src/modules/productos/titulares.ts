/** Titulares de un producto (D1): Individual, una persona al 100 %; Mancomunada, dos o más que suman 100 %. */
import { and, eq } from "drizzle-orm";
import { miembro, productoTitular } from "@/db/generado/schema";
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
  if (filas.length === 0) throw new ErrorSif("Elige de quién es la cuenta.");
  if (suma !== 10_000) throw new ErrorSif(`Los porcentajes suman ${deCentesimas(suma)} % y deben sumar 100 %.`);
  return { titularidad: filas.length === 1 ? ("Individual" as const) : ("Mancomunada" as const), filas };
}

export async function guardarTitulares(db: Db, perfilId: string, productoId: string, filas: { miembroId: string; porcentaje: string }[]): Promise<void> {
  await db.delete(productoTitular).where(and(eq(productoTitular.perfilId, perfilId), eq(productoTitular.productoId, productoId)));
  await db.insert(productoTitular).values(filas.map((f) => ({ ...f, perfilId, productoId })));
}
