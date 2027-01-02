import { unstable_rethrow } from "next/navigation";
import { Enlace } from "@/components/enlace";
import { formatearMonto } from "@/lib/dinero";
import { fechaLarga, hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { avisosVigentes, ponerAlDia } from "@/modules/deudas/estadosCuenta";

/** EP-4 HU-11: pone al día los estados de cuenta y muestra los mínimos sin cubrir. Si falla, la pantalla sigue sin él. */
export async function AvisosTarjetas() {
  const fecha = hoy();
  const avisos = await conPerfil(async (db, p) => {
    await ponerAlDia(db, p.id, fecha);
    return avisosVigentes(db, p.id);
  }).catch((error: unknown) => {
    unstable_rethrow(error);
    console.error("No se pudieron revisar los estados de cuenta", error);
    return [];
  });
  if (avisos.length === 0) return null;
  return (
    <ul aria-label="Avisos" className="grid gap-2">
      {avisos.map((a) => (
        <li key={a.deudaId} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-md border border-destructive/40 bg-card px-3 py-2 text-sm">
          <span className="min-w-0 break-words">
            {a.reaviso && "Se deshizo un pago. "}
            {a.limite < fecha
              ? `El ${fechaLarga(a.limite)} venció el pago de ${a.nombre} y faltaron ${formatearMonto(a.falta, a.moneda)} para el mínimo.`
              : `Faltan ${formatearMonto(a.falta, a.moneda)} para el pago mínimo de ${a.nombre}. ${a.limite === fecha ? "Vence hoy." : `Vence el ${fechaLarga(a.limite)}.`}`}
          </span>
          <Enlace href={`/deudas/${a.deudaId}`} className="ml-auto">
            Ver deuda
          </Enlace>
        </li>
      ))}
    </ul>
  );
}
