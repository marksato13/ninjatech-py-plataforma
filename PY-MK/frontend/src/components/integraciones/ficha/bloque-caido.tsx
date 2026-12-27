import { clasificarFallo } from "@/components/ordenes/estado-detalle";

type Props = {
  /** Qué no se pudo cargar, con artículo: «los equipos». */
  que: string;
  error: unknown;
  onRetry: () => void;
  retrying?: boolean;
};

/**
 * Aviso de un bloque de la ficha que no cargó. Queda dentro de su bloque: el resto de la
 * ficha sigue a la vista. Solo un corte o un fallo del servidor ofrece reintentar; sin
 * permiso o sin sesión, repetir la consulta daría lo mismo.
 */
export function BloqueCaido({ que, error, onRetry, retrying = false }: Props) {
  const fallo = clasificarFallo(error);
  return (
    <div className="flex flex-wrap items-center gap-2" role="status">
      <p className="form-error m-0">
        {fallo === "conexion" ? `No se pudieron cargar ${que}.`
          : fallo === "sesion" ? `Tu sesión terminó. Vuelve a entrar para ver ${que}.`
            : `No tienes acceso a ${que}.`}
      </p>
      {fallo === "conexion" ? (
        <button type="button" className="button button-secondary button-sm min-h-11" aria-label={`Reintentar ${que}`} disabled={retrying} onClick={onRetry}>
          Reintentar
        </button>
      ) : null}
    </div>
  );
}
