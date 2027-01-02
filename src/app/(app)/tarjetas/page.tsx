import { Enlace } from "@/components/enlace";
import { FilaEditable } from "@/components/fila-editable";
import { FiltroMiembro } from "@/components/filtro-miembro";
import { Formulario } from "@/components/formulario";
import { Seccion } from "@/components/seccion";
import { Badge } from "@/components/ui/badge";
import { conPerfil } from "@/lib/sesion";
import { listarMiembros } from "@/modules/perfil-miembros/miembros";
import { listarTarjetas, MODALIDADES, productosParaTarjeta, TIPOS_TARJETA } from "@/modules/tarjetas/tarjetas";
import { desactivar, editar, reactivar } from "./acciones";
import { CamposTarjeta } from "./campos-tarjeta";
import { NuevaTarjeta } from "./nueva-tarjeta";

export const metadata = { title: "Tarjetas" };

/** EP-3 HU-12 a HU-14. */
export default async function PaginaTarjetas({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { miembro: pedido, inactivas, cuenta } = await searchParams;
  const verInactivas = inactivas === "1";
  const { miembros, miembro, tarjetas, productos } = await conPerfil(async (db, p) => {
    const miembros = (await listarMiembros(db, p.id)).filter((m) => m.estado === "Activo");
    const miembro = miembros.find((m) => m.id === pedido);
    return { miembros, miembro, tarjetas: await listarTarjetas(db, p.id, { miembroId: miembro?.id }), productos: await productosParaTarjeta(db, p.id) };
  });
  const visibles = tarjetas.filter((t) => verInactivas || t.estado === "Activo");
  const totalInactivas = tarjetas.filter((t) => t.estado === "Inactivo").length;
  const opcionesMiembro = miembros.map((m): [string, string] => [m.id, m.nombre]);
  const sinInactivas = miembro ? `/tarjetas?miembro=${miembro.id}` : "/tarjetas";
  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold">Tarjetas</h1>
        <p className="text-muted-foreground">Quién trae cada una y a qué cuenta carga.</p>
      </div>
      <Seccion titulo="Nueva tarjeta">
        {productos.length > 0 ? (
          <NuevaTarjeta
            key={cuenta}
            tipos={Object.entries(TIPOS_TARJETA)}
            modalidades={Object.entries(MODALIDADES)}
            miembros={opcionesMiembro}
            productos={productos}
            cuentaInicial={productos.find((p) => p.id === cuenta)?.id}
          />
        ) : (
          <p>
            Primero registra la cuenta a la que carga. <Enlace href="/cuentas/nueva">Nueva cuenta</Enlace> o, si es de crédito, <Enlace href="/deudas/nueva">nueva deuda</Enlace>.
          </p>
        )}
      </Seccion>
      <section className="grid gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-semibold">Tus tarjetas</h2>
          {(totalInactivas > 0 || verInactivas) && (
            <Enlace href={verInactivas ? sinInactivas : `${sinInactivas}${miembro ? "&" : "?"}inactivas=1`}>{verInactivas ? "Ocultar inactivas" : `Incluir inactivas (${totalInactivas})`}</Enlace>
          )}
        </div>
        <FiltroMiembro ruta="/tarjetas" todos="Todas" miembros={miembros} actual={miembro?.id} mas={verInactivas ? { inactivas: "1" } : undefined} />
        {visibles.length > 0 ? (
          <ul className="divide-y rounded-lg border bg-card">
            {visibles.map((t) => {
              const activa = t.estado === "Activo";
              return (
                <li key={t.id}>
                  <FilaEditable
                    resumen={
                      <>
                        <span className="min-w-0 break-words font-medium">{t.alias ?? t.producto}</span>
                        <span className="tabular-nums">•••• {t.terminacion}</span>
                        <Badge variant="secondary">
                          {TIPOS_TARJETA[t.tipo]} {MODALIDADES[t.modalidad].toLowerCase()}
                        </Badge>
                        {!activa && <Badge variant="outline">Inactiva</Badge>}
                        <span className="order-last basis-full text-sm text-muted-foreground">
                          La usa {t.usa} · Carga a {t.producto}, de {t.titulares.join(" y ")}
                        </span>
                      </>
                    }
                  >
                    {activa && (
                      <Formulario accion={editar.bind(null, t.id)} boton="Guardar cambios" variante="outline">
                        <div className="grid gap-4 sm:grid-cols-2">
                          <CamposTarjeta miembros={opcionesMiembro} tarjeta={t} prefijo={`${t.id}-`} />
                        </div>
                        <p className="text-xs text-muted-foreground">La cuenta a la que carga no cambia. Si cambió, es otra tarjeta: desactiva esta y registra la nueva.</p>
                      </Formulario>
                    )}
                    <Formulario accion={(activa ? desactivar : reactivar).bind(null, t.id)} boton={activa ? "Desactivar" : "Reactivar"} variante={activa ? "destructive" : "default"} />
                  </FilaEditable>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{miembro ? `${miembro.nombre} no usa ninguna tarjeta activa.` : "Aún no hay tarjetas activas."}</p>
        )}
      </section>
    </>
  );
}
