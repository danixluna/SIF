import { CamposReparto } from "@/components/campos-reparto";
import { Formulario } from "@/components/formulario";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { conPerfil } from "@/lib/sesion";
import { listarMiembros } from "@/modules/perfil-miembros/miembros";
import { repartoPredeterminado } from "@/modules/reparto/reglas";
import { guardar } from "./acciones";

export const metadata = { title: "Reparto" };

/** EP-12 HU-01. */
export default async function PaginaReparto() {
  const { miembros, reparto } = await conPerfil(async (db, p) => ({ miembros: await listarMiembros(db, p.id), reparto: await repartoPredeterminado(db, p.id) }));
  const activos = miembros.filter((m) => m.estado === "Activo");
  const actual = reparto && Object.fromEntries(reparto.map((p) => [p.miembroId, p.porcentaje]));
  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold">Reparto de lo compartido</h1>
        <p className="text-muted-foreground">Así se dividen tus gastos e ingresos compartidos, sin importar la fecha. Al registrar uno puedes cambiarlo solo para ese.</p>
      </div>
      {activos.length < 2 ? (
        <p>Con una sola persona activa no hay nada que repartir. Agrega a alguien más en Perfil y aquí podrás elegir el reparto.</p>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Reparto predeterminado</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Formulario accion={guardar} boton="Guardar reparto">
              <CamposReparto
                integrantes={activos.map((m) => ({ id: m.id, nombre: m.nombre, principal: m.rol === "Principal" }))}
                inicial={actual && activos.every((m) => actual[m.id]) ? actual : undefined}
              />
              <p className="text-sm text-muted-foreground">Cuenta para lo que registres desde ahora. Lo que ya registraste conserva su reparto.</p>
            </Formulario>
          </CardContent>
        </Card>
      )}
    </>
  );
}
