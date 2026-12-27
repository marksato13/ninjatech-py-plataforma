/**
 * Solicitudes de cambio (35-P-03), en piezas desde D-18:
 *   - `cambio/equipo`: el equipo estima y un admin convierte en tarea.
 *   - `cambio/cliente`: el cliente aprueba o rechaza la estimación.
 *   - `cambio/insignias`: tipo de ticket, fase del cambio y garantía, para las listas.
 * El recorrido y sus reglas están en `cambio/datos.ts`.
 */
export { AvisoGarantia, BadgeFase, BadgeTipo } from "./cambio/insignias";
export { CambioEquipo } from "./cambio/equipo";
export { CambioCliente } from "./cambio/cliente";
export { faseCambio } from "./cambio/datos";
