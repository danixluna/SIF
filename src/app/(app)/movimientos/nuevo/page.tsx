import Link from "next/link";
import { Enlace } from "@/components/enlace";
import { Button } from "@/components/ui/button";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { TIPOS_CONTRAPARTE } from "@/modules/contrapartes/contrapartes";
import { COMPARTIDO, opciones, TIPOS, type Tipo } from "@/modules/transacciones/catalogos";
import { opcionesMovimiento } from "@/modules/transacciones/consultas";
import { pagarServicio } from "../acciones";
import { FormularioMovimiento, type MovimientoInicial } from "./formulario-movimiento";

export const metadata = { title: "Registrar movimiento" };

/** EP-10 HU-01, HU-05, HU-07 y HU-11; EP-12 HU-03. */
export default async function PaginaNuevoMovimiento({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { tipo, cuenta, destino, planeado, servicio, meta } = await searchParams;
  const datos = await conPerfil((db, p) => opcionesMovimiento(db, p.id));
  // EP-5 HU-06: abre con lo del servicio, para revisarlo antes de guardar.
  const s = datos.servicios.find((x) => x.id === servicio);
  const activa = (id: string | null | undefined) => datos.productos.find((p) => p.id === id)?.id;
  const proximo = s?.proximos[0] ?? "";
  const inicial: MovimientoInicial | undefined = s && {
    motivo: null, motivoLibre: null, tipoDecision: null, necesidadPercibida: null, resultadoEsperado: null, destino: "", sentido: "", montoDestino: "", meses: "", tarjeta: "", reparto: null, notas: "", porCobrar: [],
    cuenta: activa(s.productoId) ?? "",
    monto: "", // Lo propone el formulario, según la moneda de la cuenta.
    categoria: s.categoriaId,
    deQuien: s.deQuien === COMPARTIDO && datos.miembros.length < 2 ? null : s.deQuien,
    contraparte: s.proveedorId,
    servicio: s.id,
    ocurrencia: proximo,
  };
  const deMeta = datos.metas.find((m) => m.id === meta);
  const comunes = { datos, tiposContraparte: opciones(TIPOS_CONTRAPARTE), hoy: hoy(), planeadoInicial: planeado === "1" };
  return (
    <>
      <div className="grid gap-1">
        {s ? <Enlace href={`/servicios/${s.id}`}>{s.nombre}</Enlace> : deMeta ? <Enlace href={`/metas/${deMeta.id}`}>{deMeta.nombre}</Enlace> : <Enlace href="/movimientos">Movimientos</Enlace>}
        <h1 className="text-2xl font-semibold">{s ? `Pago de ${s.nombre}` : "Registrar movimiento"}</h1>
        <p className="text-muted-foreground">Algo que ya pasó, y cambia el saldo de tus cuentas, o algo que va a pasar.</p>
      </div>
      {datos.productos.length > 0 ? (
        inicial ? (
          <FormularioMovimiento {...comunes} modo="servicio" tipoInicial="Gasto" inicial={inicial} cuentaInicial={inicial.cuenta} fechaInicial={planeado === "1" && proximo > comunes.hoy ? proximo : undefined} accion={pagarServicio.bind(null, servicio!)} />
        ) : (
        <FormularioMovimiento
          {...comunes}
          tipoInicial={tipo && Object.hasOwn(TIPOS, tipo) ? (tipo as Tipo) : "Gasto"}
          metaInicial={datos.metas.find((m) => m.id === meta)?.id}
          destinoInicial={datos.productos.find((p) => p.id === destino)?.id}
          cuentaInicial={datos.productos.find((p) => p.id === cuenta)?.id ?? (datos.productos.length === 1 && !destino ? datos.productos[0]!.id : "")}
        />
        )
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
