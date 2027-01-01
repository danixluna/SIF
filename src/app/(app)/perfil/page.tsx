import Link from "next/link";
import { Campo } from "@/components/campo";
import { Formulario } from "@/components/formulario";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { fechaLarga, hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { listarMiembros } from "@/modules/perfil-miembros/miembros";
import { historialReglas, vigenteEn } from "@/modules/reparto/reglas";
import { obtenerUsuario } from "@/modules/usuario/usuario";
import { guardarNombre } from "./acciones";

export const metadata = { title: "Perfil" };

/** EP-1 HU-02 y HU-03. */
export default async function PaginaPerfil({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const verInactivos = (await searchParams).inactivos === "1";
  const { perfil, usuario, miembros, reglas } = await conPerfil(async (db, perfil) => ({
    perfil,
    usuario: await obtenerUsuario(db, perfil.usuarioId),
    miembros: await listarMiembros(db, perfil.id),
    reglas: await historialReglas(db, perfil.id),
  }));
  const vigente = vigenteEn(reglas, hoy());
  const inactivos = miembros.filter((m) => m.estado === "Inactivo").length;
  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold">{perfil.nombre}</h1>
        <p className="text-muted-foreground">
          {perfil.liquidacionActiva ? `Liquidación entre miembros activa, con periodo ${perfil.periodoLiquidacion?.toLowerCase()}.` : "Liquidación entre miembros desactivada."}
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Miembros</h2>
          </CardTitle>
          <CardAction>
            <Button asChild size="sm">
              <Link href="/miembros/nuevo">Agregar miembro</Link>
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="grid gap-3">
          <ul className="divide-y">
            {miembros
              .filter((m) => verInactivos || m.estado === "Activo")
              .map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 first:pt-0">
                  <span className="min-w-0 break-words font-medium">{m.nombre}</span>
                  <Badge variant="secondary">{m.rol}</Badge>
                  {m.estado === "Inactivo" && <Badge variant="outline">Inactivo</Badge>}
                  {m.ocupacion && <span className="text-sm text-muted-foreground">{m.ocupacion}</span>}
                  <Link href={`/miembros/${m.id}`} className="ml-auto text-sm text-primary underline-offset-4 hover:underline" aria-label={`Editar a ${m.nombre}`}>
                    Editar
                  </Link>
                </li>
              ))}
          </ul>
          {inactivos > 0 && (
            <Link href={verInactivos ? "/perfil" : "/perfil?inactivos=1"} className="text-sm text-primary underline-offset-4 hover:underline">
              {verInactivos ? "Ocultar inactivos" : `Incluir inactivos (${inactivos})`}
            </Link>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Reparto de lo compartido</h2>
          </CardTitle>
          <CardAction>
            <Link href="/reparto" className="text-sm text-primary underline-offset-4 hover:underline">
              Ver y cambiar
            </Link>
          </CardAction>
        </CardHeader>
        <CardContent>
          {vigente ? (
            <>
              <p>{vigente.partes.map((p) => `${p.nombre} ${p.porcentaje} %`).join(" · ")}</p>
              <p className="text-sm text-muted-foreground">Vigente desde el {fechaLarga(vigente.vigenteDesde)}.</p>
            </>
          ) : (
            <p className="text-muted-foreground">Con una sola persona no hace falta. Se crea al agregar a alguien más.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Tu usuario</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <p className="text-sm">
            <span className="text-muted-foreground">Nombre de usuario:</span> {usuario?.nombreUsuario}
          </p>
          <Formulario accion={guardarNombre} boton="Guardar" variante="outline">
            <Campo id="nombre_para_mostrar" etiqueta="Nombre para mostrar (opcional)" defaultValue={usuario?.nombreParaMostrar ?? ""} maxLength={100} />
          </Formulario>
        </CardContent>
      </Card>
    </>
  );
}
