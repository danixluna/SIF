import { Campo } from "@/components/campo";
import { CamposReparto } from "@/components/campos-reparto";
import { Formulario } from "@/components/formulario";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { fechaLarga, hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { listarMiembros } from "@/modules/perfil-miembros/miembros";
import { historialReglas, vigenteEn } from "@/modules/reparto/reglas";
import { guardar } from "./acciones";

export const metadata = { title: "Reparto" };

/** EP-12 HU-01. */
export default async function PaginaReparto() {
  const fecha = hoy();
  const { miembros, reglas } = await conPerfil(async (db, p) => ({ miembros: await listarMiembros(db, p.id), reglas: await historialReglas(db, p.id) }));
  const activos = miembros.filter((m) => m.estado === "Activo");
  const vigente = vigenteEn(reglas, fecha);
  const deHoy = vigente && Object.fromEntries(vigente.partes.map((p) => [p.miembroId, p.porcentaje]));
  const primera = reglas.at(-1);
  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold">Reparto de lo compartido</h1>
        <p className="text-muted-foreground">Cómo se dividen los gastos e ingresos compartidos cuando no les pones un reparto propio.</p>
      </div>
      {activos.length < 2 ? (
        <p>Con una sola persona activa no hay nada que repartir. Agrega a alguien más en Perfil y aquí podrás cambiar la regla.</p>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Nueva regla</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Formulario accion={guardar} boton="Guardar regla">
              <CamposReparto
                integrantes={activos.map((m) => ({ id: m.id, nombre: m.nombre, principal: m.rol === "Principal" }))}
                inicial={deHoy && activos.every((m) => deHoy[m.id]) ? deHoy : undefined}
              />
              <Campo
                id="vigente_desde"
                etiqueta="Vigente desde"
                type="date"
                defaultValue={fecha}
                required
                className="w-fit"
                ayuda="Aplica a los movimientos desde esa fecha hasta la regla siguiente; los anteriores no cambian. Si ya hay una regla de ese día, la reemplaza."
              />
            </Formulario>
          </CardContent>
        </Card>
      )}
      {primera && (
        <section className="grid gap-3">
          <h2 className="font-semibold">Historial</h2>
          <ul className="divide-y rounded-lg border bg-card">
            {reglas.map((r) => (
              <li key={r.id} className="grid gap-1 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">Desde el {fechaLarga(r.vigenteDesde)}</span>
                  {r === vigente && <Badge>Vigente</Badge>}
                  {r.vigenteDesde > fecha && <Badge variant="outline">Programada</Badge>}
                </div>
                <p className="text-sm">{r.partes.map((p) => `${p.nombre} ${p.porcentaje} %`).join(" · ")}</p>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">
            Antes del {fechaLarga(primera.vigenteDesde)} no hay regla. Si vas a registrar gastos compartidos anteriores, guarda una con una fecha previa.
          </p>
        </section>
      )}
    </>
  );
}
