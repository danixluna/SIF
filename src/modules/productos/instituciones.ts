/** Catálogo de instituciones financieras (EP-3 HU-10), común a todos los perfiles. */
import { eq, sql } from "drizzle-orm";
import { institucionFinanciera } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { ErrorSif } from "@/lib/errores";
import { obligatorio } from "@/lib/texto";

export type Institucion = typeof institucionFinanciera.$inferSelect;

export const TIPOS_INSTITUCION: Record<Institucion["tipo"], string> = { Banco: "Banco", Fintech: "Fintech", CasaDeBolsa: "Casa de bolsa", Otro: "Otro" };

export async function listarInstituciones(db: Db): Promise<Institucion[]> {
  return db
    .select()
    .from(institucionFinanciera)
    .where(eq(institucionFinanciera.estado, "Activo"))
    .orderBy(sql`${institucionFinanciera.nombre} = 'Otro'`, sql`sif.normalizar_nombre(${institucionFinanciera.nombre})`);
}

/** Agrega la que falte, o devuelve la que ya tenía ese nombre. Una sesión no puede escribir el catálogo de otra forma. */
export async function agregarInstitucion(db: Db, nombre: string, tipo: string): Promise<string> {
  const limpio = obligatorio(nombre, "el nombre de la institución");
  if (!(tipo in TIPOS_INSTITUCION)) throw new ErrorSif("Elige el tipo de institución.");
  const filas = await db.execute(sql`SELECT sif.agregar_institucion(${limpio}, ${tipo}::tipo_institucion) AS id`);
  return (filas as unknown as { id: string }[])[0]!.id;
}
