import type { ReactNode } from "react";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** Tarjeta con título de segundo nivel y, si hace falta, una acción a la derecha. */
export function Seccion({ titulo, accion, id, children }: { titulo: string; accion?: ReactNode; id?: string; children: ReactNode }) {
  return (
    <Card id={id}>
      <CardHeader>
        <CardTitle>
          <h2>{titulo}</h2>
        </CardTitle>
        {accion && <CardAction>{accion}</CardAction>}
      </CardHeader>
      <CardContent className="grid gap-4">{children}</CardContent>
    </Card>
  );
}
