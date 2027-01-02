import { Campo } from "@/components/campo";
import { Seleccion } from "@/components/seleccion";
import { DECISIONES, MOTIVOS, NECESIDADES, opciones, RESULTADOS } from "@/modules/transacciones/catalogos";

export interface ContextoInicial {
  motivo: string | null;
  motivoLibre: string | null;
  tipoDecision: string | null;
  necesidadPercibida: string | null;
  resultadoEsperado: string | null;
}

/** El porqué de un movimiento (HU-05). Todo es opcional. */
export function CamposContexto({ inicial, heredada }: { inicial?: ContextoInicial; /** La necesidad del servicio que se paga: se hereda y no se elige (HU-05). */ heredada?: string | null }) {
  const lista = (id: string, etiqueta: string, catalogo: Record<string, string>, valor?: string | null) => (
    <Seleccion id={id} etiqueta={etiqueta} opciones={opciones(catalogo)} vacia="Sin indicar" defaultValue={valor ?? ""} />
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {lista("motivo", "Motivo", MOTIVOS, inicial?.motivo)}
      <Campo id="motivo_libre" etiqueta="Detalle del motivo" maxLength={500} defaultValue={inicial?.motivoLibre ?? ""} />
      {lista("decision", "Cómo se decidió", DECISIONES, inicial?.tipoDecision)}
      {heredada ? (
        <div className="grid content-start gap-1.5 text-sm">
          <span className="leading-none font-medium">Qué tan necesario era</span>
          <span className="text-muted-foreground">{NECESIDADES[heredada as keyof typeof NECESIDADES]}, como su servicio</span>
          <input type="hidden" name="necesidad" value={heredada} />
        </div>
      ) : (
        lista("necesidad", "Qué tan necesario era", NECESIDADES, inicial?.necesidadPercibida)
      )}
      {lista("resultado", "Para qué", RESULTADOS, inicial?.resultadoEsperado)}
    </div>
  );
}
