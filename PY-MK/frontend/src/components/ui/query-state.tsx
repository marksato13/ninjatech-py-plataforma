import type { ReactNode } from "react";
import { Button } from "./button";

/**
 * Los otros dos estados de una consulta. «Vacío» es `EmptyState`: si una carga
 * o un fallo usan su caja, parece que no hay datos cuando no es cierto.
 */
export function LoadingState({ children }: { children: ReactNode }) {
  return <p className="state-panel m-0" role="status">{children}</p>;
}

export function ErrorState({ children, onRetry, retrying }: { children: ReactNode; onRetry?: () => void; retrying?: boolean }) {
  return (
    <div className="state-panel state-error flex flex-wrap items-center gap-3" role="alert">
      <p className="m-0">{children}</p>
      {onRetry ? <Button variant="secondary" onClick={onRetry} disabled={retrying}>Reintentar</Button> : null}
    </div>
  );
}