import { Campo } from "@/components/campo";
import { Enlace } from "@/components/enlace";
import { FilaEditable } from "@/components/fila-editable";
import { Formulario } from "@/components/formulario";
import { Seccion } from "@/components/seccion";
import { Seleccion } from "@/components/seleccion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatearMonto } from "@/lib/dinero";
import { conPerfil } from "@/lib/sesion";
import { listarContrapartes, POR_PAGINA, TIPOS_CONTRAPARTE, type Contraparte } from "@/modules/contrapartes/contrapartes";
import { crear, desactivar, editar, reactivar } from "./acciones";

export const metadata = { title: "Contrapartes" };

const TIPOS = Object.entries(TIPOS_CONTRAPARTE);

function Campos({ contraparte: c, prefijo = "" }: { contraparte?: Contraparte; prefijo?: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Campo id={`${prefijo}nombre`} name="nombre" etiqueta="Nombre" defaultValue={c?.nombre} maxLength={100} required />
      <Seleccion id={`${prefijo}tipo`} name="tipo" etiqueta="Tipo" opciones={TIPOS} defaultValue={c?.tipo} />
      <Campo id={`${prefijo}alias`} name="alias" etiqueta="Alias (opcional)" defaultValue={c?.alias ?? ""} maxLength={100} />
    </div>
  );
}

/** EP-2 HU-01 a HU-05 y HU-07. */
export default async function PaginaContrapartes({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const consulta = await searchParams;
  const filtro = { buscar: consulta.buscar?.trim().slice(0, 100) || undefined, tipo: consulta.tipo || undefined, inactivas: consulta.inactivas === "1" };
  const pagina = /^[1-9]\d{0,5}$/.test(consulta.pagina ?? "") ? Number(consulta.pagina) : 1;
  const { filas, total } = await conPerfil((db, p) => listarContrapartes(db, p.id, { ...filtro, pagina }));
  const paginas = Math.ceil(total / POR_PAGINA);
  const filtrando = Boolean(filtro.buscar || filtro.tipo);
  const irA = (n: number) =>
    `/contrapartes?${new URLSearchParams({ ...(filtro.buscar && { buscar: filtro.buscar }), ...(filtro.tipo && { tipo: filtro.tipo }), ...(filtro.inactivas && { inactivas: "1" }), pagina: String(n) })}`;
  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold">Contrapartes</h1>
        <p className="text-muted-foreground">Personas, empresas e instituciones con las que te debes o te deben dinero. Los miembros de tu hogar no van aquí.</p>
      </div>
      <Seccion titulo="Nueva contraparte">
        <Formulario accion={crear} boton="Agregar contraparte" limpiar>
          <Campos />
        </Formulario>
      </Seccion>
      <section className="grid gap-3">
        <h2 className="font-semibold">Tus contrapartes</h2>
        <form action="/contrapartes" role="search" className="grid items-end gap-3 sm:grid-cols-[1fr_14rem_auto]">
          <Campo id="buscar" etiqueta="Buscar por nombre o alias" type="search" defaultValue={filtro.buscar} maxLength={100} />
          <Seleccion id="filtro-tipo" name="tipo" etiqueta="Ver tipo" opciones={TIPOS} vacia="Todos" defaultValue={filtro.tipo ?? ""} />
          <Button type="submit" variant="outline" className="w-fit">
            Buscar
          </Button>
          <label className="flex items-center gap-2 text-sm sm:col-span-3">
            <input type="checkbox" name="inactivas" value="1" defaultChecked={filtro.inactivas} className="size-4 accent-primary" />
            Incluir inactivas
          </label>
        </form>
        {filas.length > 0 ? (
          <ul className="divide-y rounded-lg border bg-card">
            {filas.map((c) => {
              const activa = c.estado === "Activo";
              const debe = c.porCobrar.map((s) => formatearMonto(s.saldo, s.moneda)).join(" y ");
              return (
                <li key={c.id}>
                  <FilaEditable
                    resumen={
                      <>
                        <span className="min-w-0 break-words font-medium">{c.nombre}</span>
                        {c.alias && <span className="min-w-0 break-words text-sm text-muted-foreground">{c.alias}</span>}
                        <Badge variant="secondary">{TIPOS_CONTRAPARTE[c.tipo]}</Badge>
                        {!activa && <Badge variant="outline">Inactiva</Badge>}
                        {debe && <span className="text-sm">Te debe {debe}</span>}
                      </>
                    }
                  >
                    <Formulario accion={editar.bind(null, c.id)} boton="Guardar cambios" variante="outline">
                      <Campos contraparte={c} prefijo={`${c.id}-`} />
                    </Formulario>
                    <Formulario accion={(activa ? desactivar : reactivar).bind(null, c.id)} boton={activa ? "Desactivar" : "Reactivar"} variante={activa ? "destructive" : "default"}>
                      {activa && debe && <p className="text-sm">Todavía te debe {debe}. Si la desactivas, lo pendiente se conserva y lo puedes cobrar.</p>}
                    </Formulario>
                  </FilaEditable>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{filtrando ? "Ninguna coincide con la búsqueda." : "Aún no hay contrapartes."}</p>
        )}
        {paginas > 1 && (
          <nav aria-label="Páginas" className="flex items-center gap-4 text-sm">
            {pagina > 1 && <Enlace href={irA(pagina - 1)}>Anterior</Enlace>}
            <span className="text-muted-foreground">
              Página {pagina} de {paginas}
            </span>
            {pagina < paginas && <Enlace href={irA(pagina + 1)}>Siguiente</Enlace>}
          </nav>
        )}
      </section>
    </>
  );
}
