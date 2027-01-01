/**
 * Regla de reparto (EP-12 HU-01): cómo se dividen por defecto los gastos e ingresos compartidos.
 * La regla vigente en una fecha es la de mayor vigente_desde menor o igual a esa fecha.
 * La base comprueba que cada regla sume 100 (trg_regla_reparto_suma, SIFS4).
 */
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { miembro, reglaReparto, reglaRepartoMiembro } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { ErrorSif } from "@/lib/errores";
import { esFecha } from "@/lib/fechas";
import { aCentesimas, deCentesimas } from "./porcentajes";

export interface Regla {
  id: string;
  vigenteDesde: string;
  partes: { miembroId: string; nombre: string; porcentaje: string }[];
}

/** Todas las reglas del perfil, de la más reciente a la más antigua. */
export async function historialReglas(db: Db, perfilId: string): Promise<Regla[]> {
  const filas = await db
    .select({
      id: reglaReparto.id,
      vigenteDesde: reglaReparto.vigenteDesde,
      miembroId: miembro.id,
      nombre: miembro.nombre,
      porcentaje: reglaRepartoMiembro.porcentaje,
    })
    .from(reglaReparto)
    .innerJoin(reglaRepartoMiembro, and(eq(reglaRepartoMiembro.perfilId, reglaReparto.perfilId), eq(reglaRepartoMiembro.reglaRepartoId, reglaReparto.id)))
    .innerJoin(miembro, and(eq(miembro.perfilId, reglaRepartoMiembro.perfilId), eq(miembro.id, reglaRepartoMiembro.miembroId)))
    .where(eq(reglaReparto.perfilId, perfilId))
    .orderBy(desc(reglaReparto.vigenteDesde), miembro.rol, miembro.nombre);
  const reglas = new Map<string, Regla>();
  for (const { id, vigenteDesde, ...parte } of filas) {
    if (!reglas.has(id)) reglas.set(id, { id, vigenteDesde, partes: [] });
    reglas.get(id)!.partes.push(parte);
  }
  return [...reglas.values()];
}

/** La regla vigente en una fecha, a partir del historial. Las fechas AAAA-MM-DD se comparan como texto. */
export function vigenteEn(historial: Regla[], fecha: string): Regla | null {
  return historial.find((r) => r.vigenteDesde <= fecha) ?? null;
}

/**
 * Guarda la regla que rige desde `vigenteDesde`. Lleva a todos los miembros activos y a nadie más.
 * Si ya hay una regla con esa fecha, la reemplaza (la fecha es única por perfil); la bitácora guarda lo anterior.
 */
export async function guardarRegla(db: Db, perfilId: string, vigenteDesde: string, porcentajes: Record<string, string>): Promise<void> {
  if (!esFecha(vigenteDesde)) throw new ErrorSif("La fecha desde la que rige la regla no es válida.");
  await db.transaction(async (tx) => {
    // Bloquea a los miembros para que nadie entre ni salga mientras se guarda la regla.
    const activos = await tx
      .select({ id: miembro.id, nombre: miembro.nombre })
      .from(miembro)
      .where(and(eq(miembro.perfilId, perfilId), eq(miembro.estado, "Activo")))
      .for("update");
    const ids = new Set(activos.map((m) => m.id));
    if (Object.keys(porcentajes).some((id) => !ids.has(id))) throw new ErrorSif("La regla solo puede llevar a los miembros activos del perfil.");

    let suma = 0;
    const partes = activos.map((m) => {
      const valor = aCentesimas(porcentajes[m.id] ?? "");
      if (valor === null) throw new ErrorSif(`El porcentaje de ${m.nombre} debe ir de 0 a 100, con hasta 2 decimales.`);
      suma += valor;
      return { miembroId: m.id, porcentaje: deCentesimas(valor) };
    });
    if (suma !== 10_000) throw new ErrorSif(`Los porcentajes suman ${deCentesimas(suma)} % y deben sumar 100 %.`);

    const [regla] = await tx
      .insert(reglaReparto)
      .values({ perfilId, vigenteDesde })
      .onConflictDoUpdate({ target: [reglaReparto.perfilId, reglaReparto.vigenteDesde], set: { vigenteDesde: sql`excluded.vigente_desde` } })
      .returning({ id: reglaReparto.id });
    await tx.delete(reglaRepartoMiembro).where(and(eq(reglaRepartoMiembro.perfilId, perfilId), eq(reglaRepartoMiembro.reglaRepartoId, regla!.id)));
    await tx.insert(reglaRepartoMiembro).values(partes.map((p) => ({ ...p, perfilId, reglaRepartoId: regla!.id })));
  });
}

/**
 * Regla nueva por un cambio de miembros (EP-1 HU-05 y HU-07), vigente desde hoy.
 * Las reglas programadas para después de hoy se quitan: se hicieron con los miembros de antes y nunca rigieron.
 */
export async function reglaPorCambioDeMiembros(db: Db, perfilId: string, hoy: string, porcentajes: Record<string, string>): Promise<void> {
  const futuras = await db
    .select({ id: reglaReparto.id })
    .from(reglaReparto)
    .where(and(eq(reglaReparto.perfilId, perfilId), gt(reglaReparto.vigenteDesde, hoy)));
  if (futuras.length > 0) {
    const ids = futuras.map((f) => f.id);
    await db.delete(reglaRepartoMiembro).where(and(eq(reglaRepartoMiembro.perfilId, perfilId), inArray(reglaRepartoMiembro.reglaRepartoId, ids)));
    await db.delete(reglaReparto).where(and(eq(reglaReparto.perfilId, perfilId), inArray(reglaReparto.id, ids)));
  }
  await guardarRegla(db, perfilId, hoy, porcentajes);
}
