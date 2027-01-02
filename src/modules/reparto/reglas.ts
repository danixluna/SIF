/**
 * Reparto de lo compartido (EP-12 HU-01 y HU-02): uno predeterminado por perfil, sin fechas, y el de cada movimiento.
 * Cada movimiento guarda el suyo al registrarse (movimientos.ts; la base lo asegura en 0016), así que cambiar el
 * predeterminado solo cuenta para lo que se registre después.
 * La base comprueba que los porcentajes sumen 100 (SIFS3 y SIFS4).
 */
import { and, eq, sql } from "drizzle-orm";
import { miembro, reglaReparto, reglaRepartoMiembro } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { aEntero, deEntero, esCero, formatearMonto, leerMonto, type Moneda } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { aCentesimas, deCentesimas } from "./porcentajes";

export interface ParteRegla {
  miembroId: string;
  nombre: string;
  porcentaje: string;
}

/** El reparto predeterminado, con el Principal primero. null si el perfil nunca ha tenido dos miembros. */
export async function repartoPredeterminado(db: Db, perfilId: string): Promise<ParteRegla[] | null> {
  const partes = await db
    .select({ miembroId: miembro.id, nombre: miembro.nombre, porcentaje: reglaRepartoMiembro.porcentaje })
    .from(reglaReparto)
    .innerJoin(reglaRepartoMiembro, and(eq(reglaRepartoMiembro.perfilId, reglaReparto.perfilId), eq(reglaRepartoMiembro.reglaRepartoId, reglaReparto.id)))
    .innerJoin(miembro, and(eq(miembro.perfilId, reglaRepartoMiembro.perfilId), eq(miembro.id, reglaRepartoMiembro.miembroId)))
    .where(and(eq(reglaReparto.perfilId, perfilId), eq(reglaReparto.predeterminada, true)))
    .orderBy(miembro.rol, miembro.nombre);
  return partes.length > 0 ? partes : null;
}

export const describirReparto = (partes: { nombre: string; porcentaje: string }[]) => partes.map((p) => `${p.nombre} ${p.porcentaje} %`).join(", ");

/** Los miembros activos, bloqueados para que nadie entre ni salga mientras se guarda un reparto. */
const bloquearActivos = (db: Db, perfilId: string) =>
  db
    .select({ id: miembro.id, nombre: miembro.nombre })
    .from(miembro)
    .where(and(eq(miembro.perfilId, perfilId), eq(miembro.estado, "Activo")))
    .for("update");
type Activos = Awaited<ReturnType<typeof bloquearActivos>>;

function exigirActivos(activos: Activos, valores: Record<string, string>) {
  const ids = new Set(activos.map((m) => m.id));
  if (Object.keys(valores).some((id) => !ids.has(id))) throw new ErrorSif("El reparto solo puede llevar a los miembros activos del perfil.");
}

/** Lleva a todos los miembros activos y a nadie más, y suma 100. */
function leerPorcentajes(activos: Activos, porcentajes: Record<string, string>) {
  exigirActivos(activos, porcentajes);
  let suma = 0;
  const partes = activos.map((m) => {
    const valor = aCentesimas(porcentajes[m.id] ?? "");
    if (valor === null) throw new ErrorSif(`El porcentaje de ${m.nombre} debe ir de 0 a 100, con hasta 2 decimales.`);
    suma += valor;
    return { miembroId: m.id, porcentaje: deCentesimas(valor) };
  });
  if (suma !== 10_000) throw new ErrorSif(`Los porcentajes suman ${deCentesimas(suma)} % y deben sumar 100 %.`);
  return partes;
}

/** HU-01. Cambia el reparto predeterminado; la bitácora guarda el anterior. */
export async function guardarReparto(db: Db, perfilId: string, porcentajes: Record<string, string>): Promise<void> {
  await db.transaction(async (tx) => {
    const partes = leerPorcentajes(await bloquearActivos(tx, perfilId), porcentajes);
    const [actual] = await tx.select({ id: reglaReparto.id }).from(reglaReparto).where(and(eq(reglaReparto.perfilId, perfilId), eq(reglaReparto.predeterminada, true)));
    const [regla] = actual
      ? [actual]
      : await tx
          .insert(reglaReparto)
          .values({ perfilId, predeterminada: true, vigenteDesde: sql`(now() AT TIME ZONE 'America/Mexico_City')::date` })
          .onConflictDoUpdate({ target: [reglaReparto.perfilId, reglaReparto.vigenteDesde], set: { predeterminada: sql`true` } })
          .returning({ id: reglaReparto.id });
    await tx.delete(reglaRepartoMiembro).where(and(eq(reglaRepartoMiembro.perfilId, perfilId), eq(reglaRepartoMiembro.reglaRepartoId, regla!.id)));
    await tx.insert(reglaRepartoMiembro).values(partes.map((p) => ({ ...p, perfilId, reglaRepartoId: regla!.id })));
  });
}

/** HU-02: el reparto que la persona escribió para un solo movimiento. */
export interface RepartoPropio {
  criterio: string;
  /** Por Id de miembro: su porcentaje o su monto. Un monto vacío es 0. */
  valores: Record<string, string>;
}

export type FilaReparto = { miembroId: string; porcentaje: string } | { miembroId: string; monto: string };

/** El reparto que se guarda con un movimiento: el propio o, si no hay, el predeterminado. `hogar`: el monto sin lo que deben terceros. */
export async function leerReparto(db: Db, perfilId: string, propio: RepartoPropio | undefined, hogar: string, moneda: Moneda): Promise<FilaReparto[]> {
  if (!propio) {
    const partes = await repartoPredeterminado(db, perfilId);
    if (!partes) throw new ErrorSif("Aún no has dicho cómo se reparte lo compartido. Elige aquí cuánto le toca a cada quien, o guarda uno en Reparto.");
    return partes.map(({ miembroId, porcentaje }) => ({ miembroId, porcentaje }));
  }
  const activos = await bloquearActivos(db, perfilId);
  if (propio.criterio === "porcentaje") return leerPorcentajes(activos, propio.valores);
  if (propio.criterio !== "monto") throw new ErrorSif("Elige si repartes por porcentaje o por monto.");
  exigirActivos(activos, propio.valores);
  const filas = activos.map((m) => ({ miembroId: m.id, monto: leerMonto(propio.valores[m.id]?.trim() || "0", `lo que le toca a ${m.nombre}`) }));
  const suma = filas.reduce((s, f) => s + aEntero(f.monto), 0n);
  if (suma !== aEntero(hogar)) throw new ErrorSif(`Lo que le toca a cada quien suma ${formatearMonto(deEntero(suma), moneda)} y debe sumar ${formatearMonto(hogar, moneda)}.`);
  return filas;
}

/** Cómo quedó repartido un movimiento. Los montos descuentan lo que ya se deshizo, salvo que se haya deshecho todo. */
export async function repartoDe(db: Db, perfilId: string, transaccionId: string): Promise<(RepartoPropio & { criterio: "porcentaje" | "monto"; partes: { nombre: string; porcentaje: string }[] }) | null> {
  const filas = (await db.execute(sql`
    SELECT x.miembro_id::text AS id, m.nombre, x.porcentaje::text, x.monto::text,
           (v.parte - COALESCE((SELECT sum(q.parte) FROM cuenta_por_cobrar c CROSS JOIN LATERAL sif.parte_titulares(c.perfil_id, t.producto_origen_id, c.monto_condonado) q
                                 WHERE c.perfil_id = t.perfil_id AND c.transaccion_id = t.id AND c.estado = 'Condonada' AND q.miembro_id = x.miembro_id), 0))::text AS queda
      FROM transaccion_reparto x
      JOIN transaccion t ON t.perfil_id = x.perfil_id AND t.id = x.transaccion_id
      JOIN miembro m     ON m.perfil_id = x.perfil_id AND m.id = x.miembro_id
      LEFT JOIN vw_transaccion_parte_miembro v ON v.perfil_id = x.perfil_id AND v.transaccion_id = x.transaccion_id AND v.miembro_id = x.miembro_id
     WHERE x.perfil_id = ${perfilId} AND x.transaccion_id = ${transaccionId}::uuid
     ORDER BY m.rol, m.nombre`)) as unknown as { id: string; nombre: string; porcentaje: string | null; monto: string | null; queda: string | null }[];
  if (filas.length === 0) return null;
  const porMonto = filas[0]!.monto !== null;
  const deshecho = filas.every((f) => !f.queda || esCero(f.queda));
  return {
    criterio: porMonto ? "monto" : "porcentaje",
    valores: Object.fromEntries(filas.map((f) => [f.id, porMonto ? (deshecho ? f.monto! : (f.queda ?? "0")) : f.porcentaje!])),
    partes: porMonto ? [] : filas.map((f) => ({ nombre: f.nombre, porcentaje: f.porcentaje! })),
  };
}

/** Si dos repartos dan lo mismo: mismo criterio y mismo valor de cada quien; no estar es igual a 0. */
export function mismoReparto(a: RepartoPropio | null, b: RepartoPropio | null): boolean {
  if (!a || !b) return a === b;
  const ids = new Set([...Object.keys(a.valores), ...Object.keys(b.valores)]);
  return a.criterio === b.criterio && [...ids].every((id) => aEntero(a.valores[id] ?? "0") === aEntero(b.valores[id] ?? "0"));
}
