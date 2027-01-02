import { Suspense, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { salir } from "../entrar/acciones";
import { AvisosTarjetas } from "./avisos-tarjetas";
import { Navegacion } from "./navegacion";

export const dynamic = "force-dynamic";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2">
          <span className="font-semibold text-primary">SIF</span>
          <div className="order-last -mx-2.5 w-full">
            <Navegacion />
          </div>
          <form action={salir} className="ml-auto">
            <Button type="submit" variant="ghost" size="sm">
              Salir
            </Button>
          </form>
        </div>
      </header>
      <main className="mx-auto grid max-w-3xl gap-8 px-4 py-8">
        <Suspense>
          <AvisosTarjetas />
        </Suspense>
        {children}
      </main>
    </>
  );
}
