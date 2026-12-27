import type { CasoAceptacion, CasoAceptacionInput, EstadoCaso } from "@/lib/api";

export type Modo = "equipo" | "cliente";

export const ESTADO: Record<EstadoCaso, { texto: string; clase: string }> = {
  pendiente: { texto: "Pendiente", clase: "badge-pending" },
  aprobado: { texto: "Aprobado", clase: "badge-approved" },
  observado: { texto: "Observado", clase: "badge-rejected" },
};

export const VACIO: CasoAceptacionInput = { title: "", steps: "", expected: "" };

export function mismosCampos(caso: CasoAceptacion, form: CasoAceptacionInput) {
  return caso.title === form.title.trim() && caso.steps === form.steps.trim() && caso.expected === form.expected.trim();
}

/** Lo que piden los tres campos del caso antes de guardar. */
export const casoValido = (form: CasoAceptacionInput) =>
  form.title.trim().length >= 3 && form.steps.trim().length >= 3 && form.expected.trim().length >= 3;

/** Nueva posición al intercambiar dos casos; si coincidían, separa la del que se mueve. */
export const posicionAlMover = (a: CasoAceptacion, b: CasoAceptacion) =>
  a.position === b.position ? Math.max(0, b.position + (a.position <= b.position ? 1 : -1)) : b.position;
