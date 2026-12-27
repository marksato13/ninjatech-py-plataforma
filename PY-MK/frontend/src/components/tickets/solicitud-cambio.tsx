/**
 * Solicitudes de cambio (35-P-03). Las piezas viven en `./cambio/`:
 * `equipo.tsx` (estimar y convertir), `cliente.tsx` (aprobar o rechazar),
 * `comunes.tsx` (lo que ven los dos) y `datos.ts` (fases y reglas).
 */
export { AvisoGarantia, BadgeFase, BadgeTipo } from "./cambio/comunes";
export { CambioEquipo } from "./cambio/equipo";
export { CambioCliente } from "./cambio/cliente";
export { faseCambio } from "./cambio/datos";
