import Link from "next/link";
import { notFound } from "next/navigation";
import { Campo } from "@/components/campo";
import { Datos } from "@/components/datos";
import { Enlace } from "@/components/enlace";
import { Formulario } from "@/components/formulario";
import { Cifras } from "@/components/monto";
import { Seccion } from "@/components/seccion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fechaLarga, hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { detalleInversion, LIQUIDEZ, RIESGOS, TIPOS_INVERSION } from "@/modules/productos/inversiones";
import { valuar } from "../acciones";

export const metadata = { title: "Inversión" };

/** EP-3 HU-08 y HU-09. */
export default async function PaginaInversion({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const datos = await conPerfil((db, p) => detalleInversion(db, p.id, id));
  if (!datos) notFound();
  const { inversion: i, moneda, titulares } = datos;
  const activa = datos.estado === "Activo";
  const fecha = hoy();
  return (
    <>
      <div className="grid gap-1">
        <Enlace href="/cuentas" className="w-fit">
          Cuentas
        </Enlace>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-2xl font-semibold">{i.nombre}</h1>
          {!activa && <Badge variant="outline">Inactiva</Badge>}
          <Enlace href={`/inversiones/${id}/editar`} className="ml-auto">
            {activa ? "Editar inversión" : "Reactivar"}
          </Enlace>
        </div>
        <p className="text-muted-foreground">{[TIPOS_INVERSION[i.tipo], datos.institucion].filter(Boolean).join(" · ")}</p>
      </div>
      <Seccion titulo="Cuánto vale" accion={<Enlace href={`/movimientos?cuenta=${id}`}>Ver movimientos</Enlace>}>
        <Cifras moneda={moneda} cifras={[["Valor", i.valorActual], ["Lo que has puesto", i.capitalInvertido], ["Ganancia o pérdida", datos.rendimiento]]} />
        {i.fechaValuacion && <p className="text-sm text-muted-foreground">Valor actualizado al {fechaLarga(i.fechaValuacion)}.</p>}
        {activa && (
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href={`/movimientos/nuevo?tipo=Transferencia&destino=${id}`}>Comprar más</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={`/movimientos/nuevo?tipo=Transferencia&cuenta=${id}`}>Vender o retirar</Link>
            </Button>
          </div>
        )}
      </Seccion>
      {activa && (
        <Seccion titulo="Actualizar el valor" id="valuar">
          <p className="text-sm text-muted-foreground">Escribe cuánto vale ahora. SIF registra la diferencia, sin contarla como ingreso ni como gasto.</p>
          <Formulario accion={valuar.bind(null, id)} boton="Actualizar valor" variante="outline" limpiar>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo id="valor" etiqueta={`Cuánto vale (${moneda})`} inputMode="decimal" autoComplete="off" required />
              <Campo id="fecha" etiqueta="Al día" type="date" defaultValue={fecha} max={fecha} required />
            </div>
          </Formulario>
        </Seccion>
      )}
      <Seccion titulo="Datos">
        <Datos
          datos={[
            ["De quién es", titulares.length === 1 ? titulares[0]!.nombre : titulares.map((t) => `${t.nombre} ${t.porcentaje} %`).join(", ")],
            ["Cuándo puedes sacar el dinero", LIQUIDEZ[i.liquidez as keyof typeof LIQUIDEZ]],
            ["Riesgo", RIESGOS[i.nivelRiesgo as keyof typeof RIESGOS]],
          ]}
        />
      </Seccion>
    </>
  );
}
