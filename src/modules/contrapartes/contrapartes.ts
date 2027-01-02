/**
 * Contrapartes (EP-2): personas, empresas e instituciones con las que hay una relación financiera.
 * La base cuida que no haya dos activas con el mismo nombre (ux_contraparte_nombre, RT-06).
 */
import { and, eq, sql } from "drizzle-orm";
import { contraparte, miembro } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import type { Moneda } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { esUuid, obligatorio, opcional } from "@/lib/texto";

export type Contraparte = typeof contraparte.$inferSelect;
export type TipoContraparte = Contraparte["tipo"];

export const TIPOS_CONTRAPARTE: Record<TipoContraparte, string> = {
  Persona: "Persona",
  Negocio: "Negocio o comercio",
  Empresa: "Empresa",
  InstitucionFinanciera: "Institución financiera",
  Gobierno: "Gobierno",
  Organizacion: "Organización",
  Otro: "Otro",
};

/** El de quien se agrega solo con su nombre, sin darle de alta. Se puede cambiar después en Contrapartes. */
const TIPO_SIN_ELEGIR: TipoContraparte = "Otro";

export interface DatosContraparte {
  nombre: string;
  tipo: string;
  alias?: string;
}

/** RT-06: los listados se dividen en páginas de 50. */
export const POR_PAGINA = 50;

const delPerfil = (perfilId: string, id: string) => and(eq(contraparte.perfilId, perfilId), eq(contraparte.id, id));

async function rechazarMiembro(db: Db, perfilId: string, nombre: string) {
  const [m] = await db
    .select({ nombre: miembro.nombre })
    .from(miembro)
    .where(and(eq(miembro.perfilId, perfilId), eq(miembro.estado, "Activo"), sql`sif.normalizar_nombre(${miembro.nombre}) = sif.normalizar_nombre(${nombre})`));
  if (m) throw new ErrorSif(`${m.nombre} ya es miembro de tu perfil, y los miembros no se registran como contrapartes. Si es otra persona, distínguela con su apellido.`);
}

async function limpiar(db: Db, perfilId: string, d: DatosContraparte) {
  const nombre = obligatorio(d.nombre, "el nombre");
  if (!(d.tipo in TIPOS_CONTRAPARTE)) throw new ErrorSif("Elige el tipo de contraparte.");
  const tipo = d.tipo as TipoContraparte;
  if (tipo === "Persona") await rechazarMiembro(db, perfilId, nombre);
  return { nombre, tipo, alias: opcional(d.alias, "el alias") };
}

async function obtener(db: Db, perfilId: string, id: string): Promise<Contraparte> {
  const [fila] = await db.select().from(contraparte).where(delPerfil(perfilId, id)).for("update");
  if (!fila) throw new ErrorSif("Esa contraparte no existe en tu perfil.");
  return fila;
}

/** HU-01. */
export async function crearContraparte(db: Db, perfilId: string, datos: DatosContraparte): Promise<string> {
  const [fila] = await db.insert(contraparte).values({ ...(await limpiar(db, perfilId, datos)), perfilId }).returning({ id: contraparte.id });
  return fila!.id;
}

/** HU-02: lo que ya la usa sigue apuntando al mismo registro. */
export async function editarContraparte(db: Db, perfilId: string, id: string, datos: DatosContraparte): Promise<void> {
  await obtener(db, perfilId, id);
  await db.update(contraparte).set(await limpiar(db, perfilId, datos)).where(delPerfil(perfilId, id));
}

/** HU-03 y HU-07. */
export async function cambiarEstadoContraparte(db: Db, perfilId: string, id: string, estado: Contraparte["estado"]): Promise<void> {
  await obtener(db, perfilId, id);
  await db.update(contraparte).set({ estado }).where(delPerfil(perfilId, id));
}

/** HU-06: lo que se elige en otra pantalla: una que ya existe, o el nombre y tipo de una nueva. */
export interface ContraparteElegida {
  id?: string;
  nombre?: string;
  tipo?: string;
}

/**
 * HU-06: el Id de la elegida, que se crea o se reactiva junto con lo que se está guardando. null si no se eligió.
 * Un nombre que ya existe usa esa, para no fallar si se agregó mientras tanto o dos veces en el mismo formulario.
 * Basta con el nombre: sin tipo, se agrega como TIPO_SIN_ELEGIR.
 */
export async function resolverContraparte(db: Db, perfilId: string, elegida: ContraparteElegida): Promise<string | null> {
  if (elegida.id) {
    if (!esUuid(elegida.id)) throw new ErrorSif("Esa contraparte no existe en tu perfil.");
    const actual = await obtener(db, perfilId, elegida.id);
    if (actual.estado !== "Activo") await cambiarEstadoContraparte(db, perfilId, actual.id, "Activo");
    return actual.id;
  }
  const nombre = elegida.nombre?.trim();
  if (!nombre) return null;
  const [existente] = await db
    .select({ id: contraparte.id, estado: contraparte.estado })
    .from(contraparte)
    .where(and(eq(contraparte.perfilId, perfilId), sql`sif.normalizar_nombre(${contraparte.nombre}) = sif.normalizar_nombre(${nombre})`))
    .orderBy(contraparte.estado)
    .limit(1);
  if (existente) {
    if (existente.estado !== "Activo") await cambiarEstadoContraparte(db, perfilId, existente.id, "Activo");
    return existente.id;
  }
  if (!elegida.tipo) await rechazarMiembro(db, perfilId, nombre);
  return crearContraparte(db, perfilId, { nombre, tipo: elegida.tipo || TIPO_SIN_ELEGIR });
}

/** HU-06: todas, para buscar en el formulario por nombre o alias. */
export async function opcionesContraparte(db: Db, perfilId: string) {
  return db
    .select({ id: contraparte.id, nombre: contraparte.nombre, alias: contraparte.alias, activa: sql<boolean>`${contraparte.estado} = 'Activo'` })
    .from(contraparte)
    .where(eq(contraparte.perfilId, perfilId))
    .orderBy(contraparte.estado, sql`sif.normalizar_nombre(${contraparte.nombre})`);
}
export type OpcionContraparte = Awaited<ReturnType<typeof opcionesContraparte>>[number];

export interface FiltroContrapartes {
  buscar?: string;
  tipo?: string;
  inactivas?: boolean;
  pagina?: number;
}

export interface ContraparteConSaldo extends Contraparte {
  /** Lo que debe, por moneda; vacío si no debe nada. */
  porCobrar: { moneda: Moneda; saldo: string }[];
}

/** HU-04 y HU-05: por nombre, sin distinguir mayúsculas ni acentos, también por alias. */
export async function listarContrapartes(db: Db, perfilId: string, filtro: FiltroContrapartes = {}): Promise<{ filas: ContraparteConSaldo[]; total: number }> {
  const buscar = filtro.buscar?.trim();
  const condicion = and(
    eq(contraparte.perfilId, perfilId),
    filtro.inactivas ? undefined : eq(contraparte.estado, "Activo"),
    filtro.tipo && filtro.tipo in TIPOS_CONTRAPARTE ? eq(contraparte.tipo, filtro.tipo as TipoContraparte) : undefined,
    buscar
      ? sql`(strpos(sif.normalizar_nombre(${contraparte.nombre}), sif.normalizar_nombre(${buscar})) > 0
          OR strpos(sif.normalizar_nombre(${contraparte.alias}), sif.normalizar_nombre(${buscar})) > 0)`
      : undefined,
  );
  const total = await db.$count(contraparte, condicion);
  const filas = await db
    .select({
      id: contraparte.id,
      perfilId: contraparte.perfilId,
      nombre: contraparte.nombre,
      tipo: contraparte.tipo,
      alias: contraparte.alias,
      estado: contraparte.estado,
      porCobrar: sql<ContraparteConSaldo["porCobrar"]>`COALESCE((
        SELECT json_agg(json_build_object('moneda', s.moneda, 'saldo', s.saldo::text) ORDER BY s.moneda)
          FROM (SELECT v.moneda, sum(v.saldo_por_cobrar) AS saldo FROM vw_saldo_por_cobrar v
                 WHERE v.perfil_id = ${perfilId} AND v.contraparte_id = "contraparte"."id"
                 GROUP BY v.moneda HAVING sum(v.saldo_por_cobrar) > 0) s), '[]')`,
    })
    .from(contraparte)
    .where(condicion)
    .orderBy(sql`sif.normalizar_nombre(${contraparte.nombre})`, contraparte.id)
    .limit(POR_PAGINA)
    .offset((Math.max(1, filtro.pagina ?? 1) - 1) * POR_PAGINA);
  return { filas, total };
}
