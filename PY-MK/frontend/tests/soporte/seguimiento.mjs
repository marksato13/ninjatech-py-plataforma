// Compila la vista de Seguimiento con sus piezas reales y las sustituciones de cada prueba.
const PIEZAS = {
  "acciones-equipo": "tsx", avances: "tsx", cache: "ts", "cambiar-etapa": "tsx", "editar-etapas": "tsx",
  equipos: "tsx", etapas: "tsx", github: "tsx", "publicar-avance": "tsx", resumen: "tsx", tiempo: "ts", trabajo: "tsx",
};

export function cargarSeguimiento(load, src, fixtures, ...extra) {
  const modules = { ...fixtures, "./seguimiento/seguimiento.css": {} };
  const loaded = {};
  for (const [name, ext] of Object.entries(PIEZAS)) {
    const get = () => loaded[name] ??= load(`${src}components/tracking/seguimiento/${name}.${ext}`, modules, ...extra);
    for (const path of [`./${name}`, `./seguimiento/${name}`]) Object.defineProperty(modules, path, { get });
  }
  return load(`${src}components/tracking/seguimiento-vista.tsx`, modules, ...extra);
}