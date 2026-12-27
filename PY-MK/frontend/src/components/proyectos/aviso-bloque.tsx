import { clasificarFallo } from "@/components/ordenes/estado-detalle";

type Props = {
  /** Qué no se pudo cargar, en minúscula y con artículo: «los documentos». */
  que: string;
  error: unknown;
  onRetry: () => void;
  retrying: boolean;
};

/**
 * Aviso de un bloque de la ficha de proyecto que no cargó. Ocupa una línea dentro de
 * su propio bloque y no se anuncia como alerta: si fallan varios a la vez, la ficha
 * no se llena de interrupciones y el resto sigue a la vista.
 *
 * Solo un corte o un fallo del servidor ofrece reintentar. Sin permiso, sin sesión o si
 * ya no existe, repetir la consulta daría lo mismo.
 */
export function AvisoBloque({ que, error, onRetry, retrying }: Props) {
  const fallo = clasificarFallo(error);
  return (
    <div className="flex flex-wrap items-center gap-2" role="status">
      <p className="form-error m-0">
        {fallo === "conexion" ? `No se pudieron cargar ${que}.`
          : fallo === "sesion" ? `Tu sesión terminó. Vuelve a entrar para ver ${que}.`
            : `No tienes acceso a ${que}.`}
      </p>
      {fallo === "conexion" ? (
        <button type="button" className="button button-secondary button-sm min-h-11" disabled={retrying} onClick={onRetry}>
          Reintentar
        </button>
      ) : null}
    </div>
  );
}
