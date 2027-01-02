import type { ReactNode } from "react";

/** Lista de datos con su nombre; los vacíos no se muestran. */
export const Datos = ({ datos }: { datos: [nombre: string, valor: ReactNode][] }) => (
  <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
    {datos
      .filter(([, valor]) => valor)
      .map(([nombre, valor]) => (
        <div key={nombre} className="min-w-0">
          <dt className="text-sm text-muted-foreground">{nombre}</dt>
          <dd className="break-words">{valor}</dd>
        </div>
      ))}
  </dl>
);
