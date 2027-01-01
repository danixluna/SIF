import Link from "next/link";
import { Campo } from "@/components/campo";
import { Formulario } from "@/components/formulario";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { conPerfil } from "@/lib/sesion";
import { cn } from "@/lib/utils";
import { arbolCategorias, type Categoria } from "@/modules/perfil-miembros/categorias";
import { desactivar, reactivar, renombrar } from "./acciones";
import { NuevaCategoria } from "./nueva-categoria";

export const metadata = { title: "Categorías" };

const aplicaDe = (c: Categoria) => ({ ingreso: c.aplicaIngreso, gasto: c.aplicaGasto, transferencia: c.aplicaTransferencia });

function Fila({ categoria: c, hijas = 0 }: { categoria: Categoria; hijas?: number }) {
  const activa = c.estado === "Activo";
  const tipos = [c.aplicaIngreso && "Ingreso", c.aplicaGasto && "Gasto", c.aplicaTransferencia && "Transferencia"].filter(Boolean);
  return (
    <details className={cn("group px-4", c.categoriaPadreId && "pl-9")}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 py-2.5 [&::-webkit-details-marker]:hidden">
        <span className={cn("min-w-0 break-words", !c.categoriaPadreId && "font-medium", !activa && "text-muted-foreground")}>{c.nombre}</span>
        {c.esBase && <Badge variant="secondary">Base</Badge>}
        {!activa && <Badge variant="outline">Inactiva</Badge>}
        <span className="text-sm text-muted-foreground">{tipos.join(", ")}</span>
        <span className="ml-auto text-sm text-primary underline-offset-4 group-open:hidden hover:underline">Editar</span>
        <span className="ml-auto hidden text-sm text-primary underline-offset-4 group-open:inline hover:underline">Cerrar</span>
      </summary>
      <div className="grid gap-4 border-t py-4">
        <Formulario accion={renombrar.bind(null, c.id)} boton="Guardar nombre" variante="outline">
          <Campo id={`nombre-${c.id}`} name="nombre" etiqueta="Nombre" defaultValue={c.nombre} maxLength={60} required />
        </Formulario>
        <Formulario accion={(activa ? desactivar : reactivar).bind(null, c.id)} boton={activa ? "Desactivar" : "Reactivar"} variante={activa ? "destructive" : "default"}>
          {activa && hijas > 0 && <p className="text-sm text-muted-foreground">También se desactivan sus subcategorías.</p>}
        </Formulario>
      </div>
    </details>
  );
}

/** EP-1 HU-08 a HU-10. */
export default async function PaginaCategorias({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const verInactivas = (await searchParams).inactivas === "1";
  const arbol = await conPerfil((db, p) => arbolCategorias(db, p.id));
  const visible = (c: Categoria) => verInactivas || c.estado === "Activo";
  const inactivas = arbol.flatMap((c) => [c, ...c.hijas]).filter((c) => c.estado === "Inactivo").length;
  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold">Categorías</h1>
        <p className="text-muted-foreground">Con qué clasificas tus movimientos. No se borran: se desactivan, y los movimientos que ya las usan no cambian.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Nueva categoría</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <NuevaCategoria padres={arbol.filter((c) => c.estado === "Activo").map((c) => ({ id: c.id, nombre: c.nombre, aplica: aplicaDe(c) }))} />
        </CardContent>
      </Card>
      <section className="grid gap-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-semibold">Tus categorías</h2>
          {(inactivas > 0 || verInactivas) && (
            <Link href={verInactivas ? "/categorias" : "/categorias?inactivas=1"} className="text-sm text-primary underline-offset-4 hover:underline">
              {verInactivas ? "Ocultar inactivas" : `Incluir inactivas (${inactivas})`}
            </Link>
          )}
        </div>
        <ul className="divide-y rounded-lg border bg-card">
          {arbol.filter(visible).map((c) => (
            <li key={c.id}>
              <Fila categoria={c} hijas={c.hijas.filter((h) => h.estado === "Activo").length} />
              {c.hijas.some(visible) && (
                <ul>
                  {c.hijas.filter(visible).map((h) => (
                    <li key={h.id}>
                      <Fila categoria={h} />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
