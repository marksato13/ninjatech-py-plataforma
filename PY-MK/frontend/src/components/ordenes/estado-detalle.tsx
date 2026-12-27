import Link from "next/link";

import { ApiError, SessionExpiredError } from "@/lib/session-expired";
import { ErrorState } from "@/components/ui/query-state";

/**
 * Por qué no se puede mostrar la ficha de un documento. 403 y 404 se tratan igual:
 * la persona no debe poder saber si el documento existe y es de otra empresa.
 */
export type FalloDetalle = "direccion" | "no-encontrado" | "sesion" | "conexion";

export function idDeRuta(valor: string | undefined): number | null {
  return valor && /^[1-9]\d*$/.test(valor) && Number.isSafeInteger(Number(valor)) ? Number(valor) : null;
}

export function clasificarFallo(error: unknown): Exclude<FalloDetalle, "direccion"> {
  if (error instanceof SessionExpiredError || (error instanceof ApiError && error.status === 401)) return "sesion";
  if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return "no-encontrado";
  return "conexion";
}

/** Solo un corte o un fallo del servidor merece repetir la consulta. */
export function reintentarDetalle(intentos: number, error: unknown) {
  return clasificarFallo(error) === "conexion" && intentos < 1;
}

type Props = {
  fallo: FalloDetalle;
  /** «la cotización», «la orden». */
  que: string;
  listado: { href: string; texto: string };
  onRetry: () => void;
  retrying: boolean;
};

const MENSAJES: Record<FalloDetalle, (que: string) => string> = {
  direccion: (que) => `Esta dirección no corresponde a ${que}. Revisa el enlace o búscala en el listado.`,
  "no-encontrado": (que) => `No encontramos ${que}. Puede que el enlace esté mal o que ya no esté disponible para tu cuenta.`,
  sesion: () => "Tu sesión terminó. Vuelve a entrar para seguir.",
  conexion: (que) => `No se pudo cargar ${que} por un problema de conexión. Vuelve a intentarlo en unos segundos.`,
};

/** El texto de cada fallo, para quien lo muestre en otro sitio, como un diálogo. */
export function mensajeDetalle(fallo: FalloDetalle, que: string) {
  return MENSAJES[fallo](que);
}

/** Ficha imposible de mostrar: dice por qué y ofrece volver al listado o reintentar. */
export function EstadoDetalle({ fallo, que, listado, onRetry, retrying }: Props) {
  return (
    <section className="page-stack">
      <ErrorState onRetry={fallo === "conexion" ? onRetry : undefined} retrying={retrying}>
        {MENSAJES[fallo](que)}
      </ErrorState>
      <Link className="link-inline" href={listado.href}>Volver a {listado.texto}</Link>
    </section>
  );
}

/** Aviso sobre una ficha ya cargada que no se pudo actualizar: la ficha se queda. */
export function AvisoDesactualizado({ que, onRetry, retrying }: { que: string; onRetry: () => void; retrying: boolean }) {
  return (
    <ErrorState onRetry={onRetry} retrying={retrying}>
      No se pudo actualizar {que}. Se muestran los últimos datos cargados.
    </ErrorState>
  );
}
