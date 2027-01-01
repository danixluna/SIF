/** Perfil financiero (EP-1 HU-01, HU-03 y HU-04). */
import { eq } from "drizzle-orm";
import { miembro, perfilFinanciero, usuario } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { obligatorio } from "@/lib/texto";
import { partesIguales } from "@/modules/reparto/porcentajes";
import { guardarRegla } from "@/modules/reparto/reglas";
import type { RolSecundario } from "./miembros";

export async function obtenerPerfil(db: Db, usuarioId: string) {
  const [fila] = await db.select().from(perfilFinanciero).where(eq(perfilFinanciero.usuarioId, usuarioId));
  return fila ?? null;
}

export interface NuevoPerfil {
  nombreUsuario: string;
  /** Nombre Para Mostrar y nombre del miembro Principal: son la misma persona (HU-04). */
  nombrePropio: string;
  nombrePerfil: string;
  otros: { nombre: string; rol: RolSecundario }[];
}

/**
 * HU-04: crea el perfil con sus miembros y, si son dos o más, la regla en partes iguales vigente desde hoy.
 * La base copia las categorías (trg_perfil_categorias_base). Va dentro de una transacción (comoUsuario).
 */
export async function crearPerfil(db: Db, usuarioId: string, datos: NuevoPerfil, hoy: string): Promise<string> {
  const nombreUsuario = obligatorio(datos.nombreUsuario, "el nombre de usuario", 50);
  const nombrePropio = obligatorio(datos.nombrePropio, "tu nombre");
  const nombrePerfil = obligatorio(datos.nombrePerfil, "el nombre del perfil");
  const otros = datos.otros.map((m) => ({ nombre: obligatorio(m.nombre, "el nombre de un miembro"), rol: m.rol }));

  await db.update(usuario).set({ nombreUsuario, nombreParaMostrar: nombrePropio }).where(eq(usuario.id, usuarioId));
  const [perfil] = await db.insert(perfilFinanciero).values({ usuarioId, nombre: nombrePerfil }).returning({ id: perfilFinanciero.id });
  const perfilId = perfil!.id;
  const creados = await db
    .insert(miembro)
    .values([{ perfilId, nombre: nombrePropio, rol: "Principal" as const }, ...otros.map((m) => ({ ...m, perfilId }))])
    .returning({ id: miembro.id, rol: miembro.rol });
  if (creados.length > 1) {
    await guardarRegla(db, perfilId, hoy, partesIguales(creados.map((m) => ({ id: m.id, principal: m.rol === "Principal" }))));
  }
  return perfilId;
}
