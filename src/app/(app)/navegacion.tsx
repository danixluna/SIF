"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const SECCIONES = [
  { ruta: "/perfil", nombre: "Perfil", tambien: "/miembros" },
  { ruta: "/reparto", nombre: "Reparto" },
  { ruta: "/categorias", nombre: "Categorías" },
];

export function Navegacion() {
  const ruta = usePathname();
  return (
    <nav aria-label="Secciones" className="flex gap-1">
      {SECCIONES.map((s) => {
        const actual = ruta.startsWith(s.ruta) || (s.tambien !== undefined && ruta.startsWith(s.tambien));
        return (
          <Link
            key={s.ruta}
            href={s.ruta}
            aria-current={actual ? "page" : undefined}
            className={cn("rounded-md px-2.5 py-1.5 text-sm hover:bg-accent", actual ? "bg-accent font-medium" : "text-muted-foreground")}
          >
            {s.nombre}
          </Link>
        );
      })}
    </nav>
  );
}
