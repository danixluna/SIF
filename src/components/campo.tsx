import type { ComponentProps, ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Etiqueta, control y ayuda. Sin `children`, el control es un Input con las demás propiedades. */
export function Campo({
  etiqueta,
  ayuda,
  id,
  children,
  ...input
}: { etiqueta: string; ayuda?: string; id: string; children?: ReactNode } & ComponentProps<typeof Input>) {
  return (
    <div className="grid min-w-0 content-start gap-1.5">
      <Label htmlFor={id}>{etiqueta}</Label>
      {children ?? <Input id={id} name={id} aria-describedby={ayuda ? `${id}-ayuda` : undefined} {...input} />}
      {ayuda && (
        <p id={`${id}-ayuda`} className="text-xs text-muted-foreground">
          {ayuda}
        </p>
      )}
    </div>
  );
}
