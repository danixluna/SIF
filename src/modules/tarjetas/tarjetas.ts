/**
 * Tarjetas (EP-3 HU-12 a HU-14): quién trae cuál y a qué producto carga. Nunca se pide ni se guarda el número
 * completo, el vencimiento ni el código de seguridad. La base cuida a qué producto carga cada tipo (SIFP5).
 */
import { and, eq, sql } from "drizzle-orm";
import { miembro, producto, tarjeta } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { ErrorSif } from "@/lib/errores";
import { esUuid, opcional } from "@/lib/texto";

export type Tarjeta = typeof tarjeta.$inferSelect;
export const TIPOS_TARJETA: Record<Tarjeta["tipoTarjeta"], string> = { Debito: "Débito", Credito: "Crédito", Adicional: "Adicional" };
export const MODALIDADES: Record<Tarjeta["modalidad"], string> = { Fisica: "Física", Digital: "Digital" };

/** Lo que se puede cambiar después del alta (HU-13). */
export interface DatosTarjeta {
  miembroId: string;
  terminacion: string;
  alias?: string;
}
export interface NuevaTarjeta extends DatosTarjeta {
  productoId: string;
  tipo: string;
  modalidad: string;
}

const delPerfil = (perfilId: string, id: string) => and(eq(tarjeta.perfilId, perfilId), eq(tarjeta.id, id));

async function limpiar(db: Db, perfilId: string, d: DatosTarjeta) {
  const terminacion = d.terminacion.trim();
  if (!/^\d{4}$/.test(terminacion)) throw new ErrorSif("Escribe solo los últimos 4 dígitos de la tarjeta.");
  await exigirMiembroActivo(db, perfilId, d.miembroId);
  return { titularMiembroId: d.miembroId, terminacion, alias: opcional(d.alias, "el alias", 60) };
}

async function exigirMiembroActivo(db: Db, perfilId: string, id: string) {
  const [m] = esUuid(id)
    ? await db.select({ nombre: miembro.nombre, estado: miembro.estado }).from(miembro).where(and(eq(miembro.perfilId, perfilId), eq(miembro.id, id))).for("share")
    : [];
  if (!m) throw new ErrorSif("Elige quién usa la tarjeta.");
  if (m.estado !== "Activo") throw new ErrorSif(`${m.nombre} está inactivo como miembro. Reactívalo o elige a otra persona.`);
}

async function exigirProductoActivo(db: Db, perfilId: string, id: string) {
  const [p] = esUuid(id)
    ? await db.select({ estado: producto.estado }).from(producto).where(and(eq(producto.perfilId, perfilId), eq(producto.id, id))).for("share")
    : [];
  if (!p) throw new ErrorSif("Elige a qué producto carga la tarjeta.");
  if (p.estado === "Inactivo") throw new ErrorSif("La cuenta a la que carga está inactiva. Reactívala primero.");
}

async function obtener(db: Db, perfilId: string, id: string): Promise<Tarjeta> {
  const [fila] = await db.select().from(tarjeta).where(delPerfil(perfilId, id)).for("update");
  if (!fila) throw new ErrorSif("Esa tarjeta no existe en tu perfil.");
  return fila;
}

/** HU-12. */
export async function registrarTarjeta(db: Db, perfilId: string, datos: NuevaTarjeta): Promise<string> {
  if (!(datos.tipo in TIPOS_TARJETA)) throw new ErrorSif("Elige el tipo de tarjeta.");
  if (!(datos.modalidad in MODALIDADES)) throw new ErrorSif("Elige si la tarjeta es física o digital.");
  await exigirProductoActivo(db, perfilId, datos.productoId);
  const limpios = await limpiar(db, perfilId, datos);
  const [fila] = await db
    .insert(tarjeta)
    .values({ ...limpios, perfilId, productoId: datos.productoId, tipoTarjeta: datos.tipo as Tarjeta["tipoTarjeta"], modalidad: datos.modalidad as Tarjeta["modalidad"] })
    .returning({ id: tarjeta.id });
  return fila!.id;
}

/** HU-13: el producto al que carga no cambia; si cambia, es otra tarjeta. */
export async function editarTarjeta(db: Db, perfilId: string, id: string, datos: DatosTarjeta): Promise<void> {
  await obtener(db, perfilId, id);
  await db.update(tarjeta).set(await limpiar(db, perfilId, datos)).where(delPerfil(perfilId, id));
}

export async function desactivarTarjeta(db: Db, perfilId: string, id: string): Promise<void> {
  await obtener(db, perfilId, id);
  await db.update(tarjeta).set({ estado: "Inactivo" }).where(delPerfil(perfilId, id));
}

export async function reactivarTarjeta(db: Db, perfilId: string, id: string): Promise<void> {
  const actual = await obtener(db, perfilId, id);
  await exigirProductoActivo(db, perfilId, actual.productoId);
  await exigirMiembroActivo(db, perfilId, actual.titularMiembroId);
  await db.update(tarjeta).set({ estado: "Activo" }).where(delPerfil(perfilId, id));
}

export interface TarjetaListada {
  id: string;
  tipo: Tarjeta["tipoTarjeta"];
  modalidad: Tarjeta["modalidad"];
  terminacion: string;
  alias: string | null;
  estado: Tarjeta["estado"];
  miembroId: string;
  usa: string;
  productoId: string;
  producto: string;
  titulares: string[];
}

/** HU-14: todas, con quién la usa y el titular del producto al que carga. */
export async function listarTarjetas(db: Db, perfilId: string, filtro: { miembroId?: string; productoId?: string } = {}): Promise<TarjetaListada[]> {
  const filas = await db.execute(sql`
    SELECT t.id::text, t.tipo_tarjeta AS tipo, t.modalidad, t.terminacion, t.alias, t.estado, t.titular_miembro_id::text AS "miembroId", m.nombre AS usa,
           t.producto_id::text AS "productoId", s.nombre AS producto,
           (SELECT json_agg(x.nombre ORDER BY x.rol, x.nombre) FROM producto_titular pt
              JOIN miembro x ON x.perfil_id = pt.perfil_id AND x.id = pt.miembro_id
             WHERE pt.perfil_id = t.perfil_id AND pt.producto_id = t.producto_id) AS titulares
      FROM tarjeta t
      JOIN miembro m           ON m.perfil_id = t.perfil_id AND m.id = t.titular_miembro_id
      JOIN vw_producto_saldo s ON s.perfil_id = t.perfil_id AND s.producto_id = t.producto_id
     WHERE t.perfil_id = ${perfilId}
       ${filtro.miembroId ? sql`AND t.titular_miembro_id = ${filtro.miembroId}::uuid` : sql``}
       ${filtro.productoId ? sql`AND t.producto_id = ${filtro.productoId}::uuid` : sql``}
     ORDER BY sif.normalizar_nombre(COALESCE(t.alias, s.nombre)), t.terminacion, t.id`);
  return [...(filas as unknown as TarjetaListada[])];
}

/** A qué puede cargar una tarjeta: cuentas activas (débito) y deudas de tarjeta de crédito (crédito y adicional). */
export async function productosParaTarjeta(db: Db, perfilId: string): Promise<{ id: string; nombre: string; credito: boolean }[]> {
  const filas = await db.execute(sql`
    SELECT s.producto_id::text AS id, s.nombre, s.tipo_producto = 'Deuda' AS credito
      FROM vw_producto_saldo s
      LEFT JOIN deuda d ON d.perfil_id = s.perfil_id AND d.id = s.producto_id
     WHERE s.perfil_id = ${perfilId} AND ((s.tipo_producto = 'Cuenta' AND s.estado = 'Activo') OR (d.tipo = 'TarjetaCredito' AND s.estado <> 'Inactivo'))
     ORDER BY sif.normalizar_nombre(s.nombre)`);
  return [...(filas as unknown as { id: string; nombre: string; credito: boolean }[])];
}
