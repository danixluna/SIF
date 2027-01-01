/**
 * Miembros del perfil (EP-1 HU-05 a HU-07). Un miembro no inicia sesión ni es una contraparte.
 * La base protege lo que no puede romperse: un Principal activo (SIFM1), titulares activos (SIFM2)
 * y nombres sin repetir (ux_miembro_nombre).
 */
import { and, eq, sql } from "drizzle-orm";
import { miembro } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { ErrorSif } from "@/lib/errores";
import { obligatorio, opcional } from "@/lib/texto";
import { reglaPorCambioDeMiembros } from "@/modules/reparto/reglas";

export type Rol = (typeof miembro.$inferSelect)["rol"];
export type RolSecundario = Exclude<Rol, "Principal">;
export type Miembro = typeof miembro.$inferSelect;

export interface DatosMiembro {
  nombre: string;
  rol: Rol;
  rfc?: string;
  regimenFiscal?: string;
  ocupacion?: string;
}

/** Id provisional del miembro que se está agregando, para poner su porcentaje en el mismo formulario. */
export const MIEMBRO_NUEVO = "nuevo";

function limpiar(d: DatosMiembro) {
  const rfc = opcional(d.rfc, "el RFC", 13)?.toUpperCase() ?? null;
  if (rfc && !/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfc)) throw new ErrorSif("El RFC no tiene un formato válido (12 o 13 caracteres, sin espacios ni guiones).");
  return {
    nombre: obligatorio(d.nombre, "el nombre"),
    rfc,
    regimenFiscal: opcional(d.regimenFiscal, "el régimen fiscal"),
    ocupacion: opcional(d.ocupacion, "la ocupación"),
  };
}

const delPerfil = (perfilId: string, id: string) => and(eq(miembro.perfilId, perfilId), eq(miembro.id, id));

/** Todos los miembros: primero el Principal y luego por nombre. */
export async function listarMiembros(db: Db, perfilId: string): Promise<Miembro[]> {
  return db
    .select()
    .from(miembro)
    .where(eq(miembro.perfilId, perfilId))
    .orderBy(sql`${miembro.rol} <> 'Principal'`, sql`sif.normalizar_nombre(${miembro.nombre})`);
}

async function obtener(db: Db, perfilId: string, id: string): Promise<Miembro> {
  const [fila] = await db.select().from(miembro).where(delPerfil(perfilId, id)).for("update");
  if (!fila) throw new ErrorSif("Ese miembro no existe en tu perfil.");
  return fila;
}

/** HU-05. `porcentajes` lleva a los miembros activos y, con la llave MIEMBRO_NUEVO, a quien se agrega. */
export async function agregarMiembro(db: Db, perfilId: string, datos: DatosMiembro, porcentajes: Record<string, string>, hoy: string): Promise<string> {
  if (datos.rol === "Principal") throw new ErrorSif("Agrega a la persona como Pareja u Otro; después puedes pasarle el rol Principal.");
  const [fila] = await db.insert(miembro).values({ ...limpiar(datos), rol: datos.rol, perfilId }).returning({ id: miembro.id });
  const { [MIEMBRO_NUEVO]: suyo, ...resto } = porcentajes;
  await reglaPorCambioDeMiembros(db, perfilId, hoy, { ...resto, [fila!.id]: suyo ?? "" });
  return fila!.id;
}

/** HU-06. Al pasar el rol Principal a otra persona, quien lo tenía toma el rol que esa persona deja. */
export async function editarMiembro(db: Db, perfilId: string, id: string, datos: DatosMiembro): Promise<void> {
  const actual = await obtener(db, perfilId, id);
  const limpios = limpiar(datos);
  if (actual.rol === "Principal" && datos.rol !== "Principal") {
    throw new ErrorSif("Siempre hay un miembro Principal. Para cambiarlo, edita a la otra persona y asígnale ese rol.");
  }
  if (actual.rol !== "Principal" && datos.rol === "Principal") {
    if (actual.estado !== "Activo") throw new ErrorSif("Reactiva a esta persona antes de asignarle el rol Principal.");
    await db.update(miembro).set({ rol: actual.rol }).where(and(eq(miembro.perfilId, perfilId), eq(miembro.rol, "Principal")));
  }
  await db.update(miembro).set({ ...limpios, rol: datos.rol }).where(delPerfil(perfilId, id));
}

/** HU-07. Pide la regla nueva sin la persona, vigente desde hoy; su historia no cambia. */
export async function desactivarMiembro(db: Db, perfilId: string, id: string, porcentajes: Record<string, string>, hoy: string): Promise<void> {
  const actual = await obtener(db, perfilId, id);
  if (actual.estado !== "Activo") throw new ErrorSif(`${actual.nombre} ya no está entre los miembros activos.`);
  if (actual.rol === "Principal") throw new ErrorSif("No se puede desactivar al miembro Principal.");
  await db.update(miembro).set({ estado: "Inactivo" }).where(delPerfil(perfilId, id));
  await reglaPorCambioDeMiembros(db, perfilId, hoy, porcentajes);
}

/** HU-07. Quien vuelve entra otra vez a la regla de reparto, igual que un miembro nuevo. */
export async function reactivarMiembro(db: Db, perfilId: string, id: string, porcentajes: Record<string, string>, hoy: string): Promise<void> {
  const actual = await obtener(db, perfilId, id);
  if (actual.estado === "Activo") throw new ErrorSif(`${actual.nombre} ya está activo.`);
  await db.update(miembro).set({ estado: "Activo" }).where(delPerfil(perfilId, id));
  await reglaPorCambioDeMiembros(db, perfilId, hoy, porcentajes);
}

/** Productos y tarjetas activos que impiden desactivar a un miembro (HU-07). */
export async function titularidadesActivas(db: Db, perfilId: string, id: string): Promise<{ tipo: string; nombre: string }[]> {
  const filas = await db.execute(sql`SELECT tipo, nombre FROM sif.titularidades_activas(${perfilId}::uuid, ${id}::uuid)`);
  return [...(filas as unknown as { tipo: string; nombre: string }[])].map(({ tipo, nombre }) => ({ tipo, nombre }));
}
