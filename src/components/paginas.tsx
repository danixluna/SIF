import { Enlace } from "./enlace";

/** Anterior y siguiente de un listado (RT-06). Con una sola página no hace falta. */
export function Paginas({ pagina, total, porPagina, irA }: { pagina: number; total: number; porPagina: number; irA: (pagina: number) => string }) {
  const paginas = Math.ceil(total / porPagina);
  if (paginas < 2) return null;
  return (
    <nav aria-label="Páginas" className="flex items-center gap-4 text-sm">
      {pagina > 1 && <Enlace href={irA(pagina - 1)}>Anterior</Enlace>}
      <span className="text-muted-foreground">
        Página {pagina} de {paginas}
      </span>
      {pagina < paginas && <Enlace href={irA(pagina + 1)}>Siguiente</Enlace>}
    </nav>
  );
}
