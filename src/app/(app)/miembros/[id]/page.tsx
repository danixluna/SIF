import { notFound } from "next/navigation";
import { CamposReparto } from "@/components/campos-reparto";
import { Formulario } from "@/components/formulario";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { listarMiembros, titularidadesActivas } from "@/modules/perfil-miembros/miembros";
import { historialReglas } from "@/modules/reparto/reglas";
import { desactivar, editar, reactivar } from "../acciones";
import { AvisoRegla } from "../aviso-regla";
import { CamposMiembro } from "../campos-miembro";

export const metadata = { title: "Editar miembro" };

/** EP-1 HU-06 y HU-07. */
export default async function PaginaMiembro({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const datos = await conPerfil(async (db, p) => {
    const miembros = await listarMiembros(db, p.id);
    const miembro = miembros.find((m) => m.id === id);
    return miembro && { miembro, miembros, reglas: await historialReglas(db, p.id), titularidades: await titularidadesActivas(db, p.id, id) };
  });
  if (!datos) notFound();
  const { miembro, miembros, reglas, titularidades } = datos;
  const activo = miembro.estado === "Activo";
  const principal = miembro.rol === "Principal";
  const actualPrincipal = miembros.find((m) => m.rol === "Principal")?.nombre;
  const integrantes = miembros
    .filter((m) => (m.id === id ? !activo : m.estado === "Activo"))
    .map((m) => ({ id: m.id, nombre: m.nombre, principal: m.rol === "Principal" }));
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 break-words text-2xl font-semibold">{miembro.nombre}</h1>
        {!activo && <Badge variant="outline">Inactivo</Badge>}
      </div>
      <Formulario accion={editar.bind(null, id)} boton="Guardar cambios">
        <CamposMiembro
          miembro={miembro}
          roles={principal ? ["Principal"] : activo ? ["Pareja", "Otro", "Principal"] : ["Pareja", "Otro"]}
          ayudaRol={
            principal
              ? "Siempre hay un Principal. Para cambiarlo, edita a la otra persona y asígnale ese rol."
              : activo
                ? `Si eliges Principal, ${actualPrincipal} pasa a ser ${miembro.rol}.`
                : undefined
          }
        />
      </Formulario>
      {!principal && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{activo ? "Desactivar" : "Reactivar"}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            {activo && titularidades.length > 0 ? (
              <div className="grid gap-2 text-sm">
                <p>No se puede desactivar a {miembro.nombre} mientras sea titular de:</p>
                <ul className="list-disc pl-5">
                  {titularidades.map((t, i) => (
                    <li key={i}>
                      {t.tipo}: {t.nombre}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <>
                <p className="text-sm">
                  {activo ? "Deja de aparecer al registrar movimientos, pero conserva su historia. Lo puedes reactivar después." : "Vuelve a aparecer al registrar movimientos y entra otra vez al reparto."}
                </p>
                <AvisoRegla hoy={hoy()} reglas={reglas} />
                <Formulario accion={(activo ? desactivar : reactivar).bind(null, id)} boton={activo ? "Desactivar" : "Reactivar"} variante={activo ? "destructive" : "default"}>
                  <CamposReparto integrantes={integrantes} />
                </Formulario>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );
}
