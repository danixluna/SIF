import Link from "next/link";
import { cn } from "@/lib/utils";

/** Ver lo de todo el hogar o lo de una persona (RT-06). Con una sola persona no hace falta. */
export function FiltroMiembro({ ruta, todos, miembros, actual, mas }: { ruta: string; todos: string; miembros: { id: string; nombre: string }[]; actual?: string; mas?: Record<string, string> }) {
  if (miembros.length < 2) return null;
  return (
    <nav aria-label="Filtrar por miembro" className="flex flex-wrap gap-1.5">
      {[{ id: "", nombre: todos }, ...miembros].map((m) => {
        const activo = m.id === (actual ?? "");
        const consulta = new URLSearchParams({ ...mas, ...(m.id && { miembro: m.id }) }).toString();
        return (
          <Link
            key={m.id}
            href={consulta ? `${ruta}?${consulta}` : ruta}
            aria-current={activo ? "true" : undefined}
            className={cn("max-w-full truncate rounded-full border px-3 py-1 text-sm hover:bg-accent", activo && "border-primary bg-accent font-medium")}
          >
            {m.nombre}
          </Link>
        );
      })}
    </nav>
  );
}
