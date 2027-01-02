import Link from "next/link";
import { Enlace } from "@/components/enlace";
import { Button } from "@/components/ui/button";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { TIPOS_CONTRAPARTE } from "@/modules/contrapartes/contrapartes";
import { opciones, TIPOS, type Tipo } from "@/modules/transacciones/catalogos";
import { opcionesMovimiento } from "@/modules/transacciones/consultas";
import { FormularioMovimiento } from "./formulario-movimiento";

export const metadata = { title: "Registrar movimiento" };

/** EP-10 HU-01, HU-05, HU-07 y HU-11; EP-12 HU-03. */
export default async function PaginaNuevoMovimiento({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { tipo, cuenta, destino } = await searchParams;
  const datos = await conPerfil((db, p) => opcionesMovimiento(db, p.id));
  return (
    <>
      <div className="grid gap-1">
        <Enlace href="/movimientos">Movimientos</Enlace>
        <h1 className="text-2xl font-semibold">Registrar movimiento</h1>
        <p className="text-muted-foreground">Algo que ya pasó. Al guardarlo cambia el saldo de tus cuentas.</p>
      </div>
      {datos.productos.length > 0 ? (
        <FormularioMovimiento
          datos={datos}
          tiposContraparte={opciones(TIPOS_CONTRAPARTE)}
          hoy={hoy()}
          tipoInicial={tipo && Object.hasOwn(TIPOS, tipo) ? (tipo as Tipo) : "Gasto"}
          destinoInicial={datos.productos.find((p) => p.id === destino)?.id}
          cuentaInicial={datos.productos.find((p) => p.id === cuenta)?.id ?? (datos.productos.length === 1 && !destino ? datos.productos[0]!.id : "")}
        />
      ) : (
        <div className="grid justify-items-start gap-3">
          <p>Primero registra al menos una cuenta: de ahí sale o ahí llega el dinero.</p>
          <Button asChild>
            <Link href="/cuentas/nueva">Nueva cuenta</Link>
          </Button>
        </div>
      )}
    </>
  );
}
