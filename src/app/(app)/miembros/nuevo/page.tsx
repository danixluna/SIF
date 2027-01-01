import { CamposReparto } from "@/components/campos-reparto";
import { Formulario } from "@/components/formulario";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { listarMiembros, MIEMBRO_NUEVO } from "@/modules/perfil-miembros/miembros";
import { historialReglas } from "@/modules/reparto/reglas";
import { agregar } from "../acciones";
import { AvisoRegla } from "../aviso-regla";
import { CamposMiembro } from "../campos-miembro";

export const metadata = { title: "Agregar miembro" };

/** EP-1 HU-05: el alta pide también la regla de reparto con la persona nueva. */
export default async function MiembroNuevo() {
  const { miembros, reglas } = await conPerfil(async (db, p) => ({ miembros: await listarMiembros(db, p.id), reglas: await historialReglas(db, p.id) }));
  const activos = miembros.filter((m) => m.estado === "Activo");
  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold">Agregar miembro</h1>
        <p className="text-muted-foreground">Una persona cuyas cuentas, ingresos y gastos vas a llevar. No entra a SIF.</p>
      </div>
      <Formulario accion={agregar} boton="Agregar miembro" className="gap-8">
        <CamposMiembro roles={activos.some((m) => m.rol === "Pareja") ? ["Otro", "Pareja"] : ["Pareja", "Otro"]} />
        <section className="grid gap-3">
          <h2 className="font-semibold">Nuevo reparto de lo compartido</h2>
          <AvisoRegla hoy={hoy()} reglas={reglas} />
          <CamposReparto
            integrantes={[...activos.map((m) => ({ id: m.id, nombre: m.nombre, principal: m.rol === "Principal" })), { id: MIEMBRO_NUEVO, nombre: "Nuevo miembro", principal: false }]}
          />
        </section>
      </Formulario>
    </>
  );
}
