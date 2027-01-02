/** El mensaje para la persona de cualquier rechazo conocido: el de la aplicación o el de la base, según su módulo. */
import { mensajeDeError as deContrapartes } from "@/modules/contrapartes/errores";
import { mensajeDeError as dePerfil } from "@/modules/perfil-miembros/errores";
import { mensajeDeError as deMetas } from "@/modules/metas/errores";
import { mensajeDeError as dePresupuesto } from "@/modules/presupuesto/errores";
import { mensajeDeError as deProductos } from "@/modules/productos/errores";
import { mensajeDeError as deServicios } from "@/modules/servicios/errores";
import { traducirError } from "@/modules/transacciones/errores";

/** null si no es un rechazo conocido: hay que dejarlo pasar. */
export function mensajeDeRechazo(error: unknown): string | null {
  return dePerfil(error) ?? deContrapartes(error) ?? deProductos(error) ?? deServicios(error) ?? deMetas(error) ?? dePresupuesto(error) ?? traducirError(error)?.mensaje ?? null;
}
