import type { Db } from "@/db/tipos";
import { hoy } from "@/lib/fechas";
import { listarMiembros } from "@/modules/perfil-miembros/miembros";
import { listarInstituciones, TIPOS_INSTITUCION } from "@/modules/productos/instituciones";
import { historialReglas, vigenteEn } from "@/modules/reparto/reglas";

/** Opciones que comparten el alta y la edición de una cuenta. */
export async function datosParaCuenta(db: Db, perfilId: string) {
  const miembros = (await listarMiembros(db, perfilId)).filter((m) => m.estado === "Activo");
  const regla = vigenteEn(await historialReglas(db, perfilId), hoy());
  const partes = regla && Object.fromEntries(regla.partes.map((p) => [p.miembroId, p.porcentaje]));
  return {
    miembros: miembros.map((m) => ({ id: m.id, nombre: m.nombre, principal: m.rol === "Principal" })),
    propuesta: partes && miembros.every((m) => partes[m.id]) ? partes : undefined,
    instituciones: (await listarInstituciones(db)).map((i): [string, string] => [i.id, i.nombre]),
    tiposInstitucion: Object.entries(TIPOS_INSTITUCION),
  };
}
