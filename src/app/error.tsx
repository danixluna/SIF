"use client";

import { Button } from "@/components/ui/button";

export default function ErrorInesperado({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto grid max-w-md justify-items-start gap-4 px-4 py-16">
      <h1 className="text-xl font-semibold">Algo falló</h1>
      <p className="text-muted-foreground">No se pudo completar la operación. Lo que no viste confirmado no se guardó.</p>
      <Button onClick={reset}>Intentar de nuevo</Button>
    </main>
  );
}
