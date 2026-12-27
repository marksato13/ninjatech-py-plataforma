// Carga la pantalla de Requisitos con sus piezas (D-15), con el cargador y los módulos falsos
// de cada prueba. Devuelve lo que exporta `requisitos.tsx`.
const PIEZAS = ["datos", "contenido", "aprobacion", "borrador", "edicion", "respuesta"];

export function cargarRequisitos(load, fixtures) {
  const modulos = { ...fixtures, "./requisitos.module.css": new Proxy({}, { get: (_, clave) => String(clave) }) };
  for (const pieza of PIEZAS) modulos[`./${pieza}`] = load(`components/requisitos/${pieza}.${pieza === "datos" ? "ts" : "tsx"}`, modulos);
  return load("components/requisitos/requisitos.tsx", modulos);
}
