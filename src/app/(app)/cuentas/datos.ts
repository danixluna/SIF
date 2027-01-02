import type { Db } from "@/db/tipos";
import { texto } from "@/lib/formularios";
import { listarMiembros } from "@/modules/perfil-miembros/miembros";
import { agregarInstitucion, listarInstituciones, TIPOS_INSTITUCION } from "@/modules/productos/instituciones";
import { repartoPredeterminado } from "@/modules/reparto/reglas";
import { INSTITUCION_NUEVA } from "./constantes";

/** Opciones que comparten el alta y la edición de una cuenta. */
export async function datosParaCuenta(db: Db, perfilId: string) {
  const miembros = (await listarMiembros(db, perfilId)).filter((m) => m.estado === "Activo");
  const reparto = await repartoPredeterminado(db, perfilId);
  const partes = reparto && Object.fromEntries(reparto.map((p) => [p.miembroId, p.porcentaje]));
  return {
    miembros: miembros.map((m) => ({ id: m.id, nombre: m.nombre, principal: m.rol === "Principal" })),
    propuesta: partes && miembros.every((m) => partes[m.id]) ? partes : undefined,
    instituciones: (await listarInstituciones(db)).map((i): [string, string] => [i.id, i.nombre]),
    tiposInstitucion: Object.entries(TIPOS_INSTITUCION),
  };
}

/** La elegida, o la que se agrega en el mismo formulario (HU-10). */
export async function leerInstitucion(db: Db, datos: FormData): Promise<string> {
  const id = texto(datos, "institucion");
  return id === INSTITUCION_NUEVA ? agregarInstitucion(db, texto(datos, "institucion_nombre"), texto(datos, "institucion_tipo")) : id;
}
