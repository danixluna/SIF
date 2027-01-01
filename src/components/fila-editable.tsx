import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Renglón de una lista que se abre para editarlo o hacer algo con él. */
export function FilaEditable({ resumen, accion = "Editar", className, children }: { resumen: ReactNode; accion?: string; className?: string; children: ReactNode }) {
  return (
    <details className={cn("group px-4", className)}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 py-2.5 [&::-webkit-details-marker]:hidden">
        {resumen}
        <span className="ml-auto text-sm text-primary underline-offset-4 group-open:hidden hover:underline">{accion}</span>
        <span className="ml-auto hidden text-sm text-primary underline-offset-4 group-open:inline hover:underline">Cerrar</span>
      </summary>
      <div className="grid gap-4 border-t py-4">{children}</div>
    </details>
  );
}
