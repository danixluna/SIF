"use client";

import { startTransition, useActionState, useEffect, useEffectEvent, useRef, type ComponentProps, type ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Enlace } from "@/components/enlace";
import { Button } from "@/components/ui/button";
import type { Accion } from "@/lib/formularios";
import { cn } from "@/lib/utils";

interface Props {
  accion: Accion;
  boton: string;
  variante?: ComponentProps<typeof Button>["variant"];
  /** Después de guardar sin errores. */
  alGuardar?: () => void;
  /** Vacía los campos después de guardar, para capturar otro. */
  limpiar?: boolean;
  className?: string;
  children?: ReactNode;
}

/** Formulario con una acción del servidor: muestra el rechazo y conserva lo capturado. */
export function Formulario({ accion, boton, variante, alGuardar, limpiar, className, children }: Props) {
  const [estado, enviar, enviando] = useActionState(accion, {});
  const formulario = useRef<HTMLFormElement>(null);
  const avisar = useEffectEvent(() => {
    if (limpiar) formulario.current?.reset();
    alGuardar?.();
  });
  useEffect(() => {
    if (estado.listo) avisar();
  }, [estado]);
  return (
    <form
      ref={formulario}
      action={enviar}
      onSubmit={(evento) => {
        // React limpia los campos después de una acción de formulario; enviándola aquí se conservan si hay un error.
        evento.preventDefault();
        const datos = new FormData(evento.currentTarget);
        startTransition(() => enviar(datos));
      }}
      className={cn("grid gap-4", className)}
    >
      {children}
      {estado.error && (
        <Alert variant="destructive">
          <AlertDescription>
            {estado.error}
            {estado.enlace && <Enlace href={estado.enlace}>Ver el movimiento</Enlace>}
          </AlertDescription>
        </Alert>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" variant={variante} disabled={enviando}>
          {enviando ? "Guardando…" : boton}
        </Button>
        {estado.listo && !enviando && (
          <span role="status" className="text-sm text-muted-foreground">
            {estado.listo}
          </span>
        )}
      </div>
    </form>
  );
}
