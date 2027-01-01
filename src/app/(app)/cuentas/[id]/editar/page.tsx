import { notFound } from "next/navigation";
import { Campo } from "@/components/campo";
import { Enlace } from "@/components/enlace";
import { Formulario } from "@/components/formulario";
import { Seccion } from "@/components/seccion";
import { Badge } from "@/components/ui/badge";
import { esCero, formatearMonto } from "@/lib/dinero";
import { fechaLarga } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { BASES, MODELOS, PERIODICIDADES, planeadasPendientes } from "@/modules/productos/cuentas";
import { detalleCuenta } from "@/modules/productos/resumen";
import { listarTarjetas } from "@/modules/tarjetas/tarjetas";
import { desactivar, editar, guardarRendimiento, reactivar } from "../../acciones";
import { CampoInstitucion } from "../../campo-institucion";
import { CamposTitulares } from "../../campos-titulares";
import { datosParaCuenta } from "../../datos";
import { CamposRendimiento } from "./campos-rendimiento";

export const metadata = { title: "Editar cuenta" };

/** EP-3 HU-02 a HU-04. */
export default async function PaginaEditarCuenta({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const datos = await conPerfil(async (db, p) => {
    const detalle = await detalleCuenta(db, p.id, id);
    return (
      detalle && {
        detalle,
        opciones: await datosParaCuenta(db, p.id),
        tarjetas: (await listarTarjetas(db, p.id, { productoId: id })).filter((t) => t.estado === "Activo"),
        planeadas: await planeadasPendientes(db, p.id, id),
      }
    );
  });
  if (!datos) notFound();
  const { detalle, opciones, tarjetas, planeadas } = datos;
  const { cuenta, moneda } = detalle;
  const activa = detalle.estado === "Activo";
  const apartados = detalle.apartados.filter((a) => a.estado === "Activo");
  const conSaldo = !esCero(cuenta.saldoActual);
  return (
    <>
      <div className="grid gap-1">
        <Enlace href={`/cuentas/${id}`} className="w-fit">
          Volver a la cuenta
        </Enlace>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-2xl font-semibold">{cuenta.nombre}</h1>
          {!activa && <Badge variant="outline">Inactiva</Badge>}
        </div>
      </div>
      {activa && (
        <>
          <Formulario accion={editar.bind(null, id)} boton="Guardar cambios">
            <Campo id="nombre" etiqueta="Nombre" defaultValue={cuenta.nombre} maxLength={60} required />
            {cuenta.tipoCuenta !== "Efectivo" && <CampoInstitucion instituciones={opciones.instituciones} tipos={opciones.tiposInstitucion} inicial={cuenta.institucionFinancieraId ?? ""} />}
            <CamposTitulares miembros={opciones.miembros} propuesta={opciones.propuesta} actuales={Object.fromEntries(detalle.titulares.map((t) => [t.id, t.porcentaje]))} />
            <p className="text-sm text-muted-foreground">
              Cambia de quién es la cuenta solo para corregir un error de captura: la corrección vale para toda su historia. El saldo no se edita aquí; se cuadra desde la cuenta.
            </p>
          </Formulario>
          {cuenta.tipoCuenta !== "Efectivo" && (
            <Seccion titulo="Rendimiento">
              <Formulario accion={guardarRendimiento.bind(null, id)} boton="Guardar rendimiento" variante="outline">
                <CamposRendimiento
                  genera={cuenta.generaRendimiento}
                  tasa={cuenta.tasa?.replace(/\.?0+$/, "")}
                  modelo={cuenta.generaRendimiento ? cuenta.modeloGeneracionRendimiento : undefined}
                  periodicidad={cuenta.periodicidadPagoRendimiento ?? undefined}
                  base={cuenta.baseCalculoRendimiento ?? undefined}
                  opciones={{ modelos: Object.entries(MODELOS), periodicidades: Object.entries(PERIODICIDADES), bases: Object.entries(BASES) }}
                />
                <p className="text-xs text-muted-foreground">Solo guarda las condiciones. SIF todavía no calcula el rendimiento.</p>
              </Formulario>
            </Seccion>
          )}
        </>
      )}
      <Seccion titulo={activa ? "Desactivar" : "Reactivar"}>
        {activa && (conSaldo || apartados.length > 0) ? (
          <div className="grid gap-2 text-sm">
            <p>Para desactivar esta cuenta primero hace falta:</p>
            <ul className="list-disc space-y-1 pl-5">
              {apartados.length > 0 && (
                <li>
                  Vaciar y desactivar sus apartados ({apartados.map((a) => a.nombre).join(", ")}). <Enlace href={`/cuentas/${id}#mover`}>Mover dinero</Enlace>
                </li>
              )}
              {conSaldo && (
                <li>
                  Dejar su saldo en 0; hoy tiene {formatearMonto(cuenta.saldoActual, moneda)}. <Enlace href={`/cuentas/${id}#cuadrar`}>Registrar un ajuste</Enlace>
                </li>
              )}
            </ul>
          </div>
        ) : (
          <>
            <div className="grid gap-2 text-sm">
              <p>{activa ? "Deja de aparecer, pero conserva su historia. La puedes reactivar después." : "Vuelve a aparecer en tus cuentas. Sus apartados y tarjetas se reactivan por separado."}</p>
              {activa && tarjetas.length > 0 && (
                <p>
                  También se {tarjetas.length === 1 ? "desactiva la tarjeta" : "desactivan las tarjetas"} con terminación {tarjetas.map((t) => t.terminacion).join(", ")}.
                </p>
              )}
              {activa && planeadas.length > 0 && (
                <>
                  <p>Tiene movimientos planeados que no podrás confirmar mientras esté inactiva:</p>
                  <ul className="list-disc pl-5">
                    {planeadas.map((t) => (
                      <li key={t.id}>{[t.tipo, t.monto && formatearMonto(t.monto, t.moneda), t.fecha && fechaLarga(t.fecha)].filter(Boolean).join(" · ")}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            <Formulario accion={(activa ? desactivar : reactivar).bind(null, id)} boton={activa ? "Desactivar" : "Reactivar"} variante={activa ? "destructive" : "default"} />
          </>
        )}
      </Seccion>
    </>
  );
}
