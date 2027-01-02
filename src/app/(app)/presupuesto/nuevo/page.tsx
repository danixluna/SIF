import { redirect } from "next/navigation";
import { Enlace } from "@/components/enlace";
import { hoy } from "@/lib/fechas";
import { conPerfil } from "@/lib/sesion";
import { esPeriodo, nombreMes, TIPOS_CONCEPTO, type TipoConcepto } from "@/modules/presupuesto/catalogos";
import { verPresupuesto } from "@/modules/presupuesto/presupuestos";
import { opcionesMovimiento } from "@/modules/transacciones/consultas";
import { agregar } from "../acciones";
import { FormularioConcepto } from "../formulario-concepto";

export const metadata = { title: "Agregar al presupuesto" };

/** EP-9 HU-02. */
export default async function PaginaConceptoNuevo({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { mes, tipo } = await searchParams;
  const periodo = esPeriodo(mes) ? mes : hoy().slice(0, 7);
  const datos = await conPerfil(async (db, p) => ({ p: await verPresupuesto(db, p.id, periodo, hoy()), opciones: await opcionesMovimiento(db, p.id) }));
  if (datos.p?.estado !== "Abierto") redirect(`/presupuesto?mes=${periodo}`);
  const { productos, categorias, miembros } = datos.opciones;
  return (
    <>
      <div className="grid gap-1">
        <Enlace href={`/presupuesto?mes=${periodo}`}>Presupuesto de {nombreMes(periodo)}</Enlace>
        <h1 className="text-2xl font-semibold">Agregar al presupuesto</h1>
        <p className="text-muted-foreground">Lo que esperas recibir, gastar, pagar o ahorrar.</p>
      </div>
      <FormularioConcepto
        accion={agregar.bind(null, datos.p.id, periodo)}
        periodo={periodo}
        datos={{ productos, categorias, miembros }}
        servicios={datos.p.serviciosFuera}
        tipoInicial={tipo && Object.hasOwn(TIPOS_CONCEPTO, tipo) ? (tipo as TipoConcepto) : "GastoOperativo"}
      />
    </>
  );
}
