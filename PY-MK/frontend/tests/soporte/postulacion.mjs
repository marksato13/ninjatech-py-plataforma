// Compila la ficha de una postulación con sus piezas reales y las sustituciones de cada prueba.
const PIEZAS = {
  textos: "ts", ficha: "ts", "enlace-archivo": "tsx", resumen: "tsx", revisores: "tsx", "cambiar-estado": "tsx",
  revisiones: "tsx", notas: "tsx", adjuntos: "tsx", historial: "tsx",
};

export function cargarPostulacion(load, fixtures) {
  const modules = { ...fixtures, "./cambiar-estado.module.css": {} };
  const loaded = {};
  for (const [name, ext] of Object.entries(PIEZAS)) {
    const get = () => loaded[name] ??= load(`components/postulaciones/${name}.${ext}`, modules);
    for (const path of [`./${name}`, `@/components/postulaciones/${name}`]) Object.defineProperty(modules, path, { get });
  }
  const page = load("app/(admin)/dashboard/applications/[applicationId]/page.tsx", modules).default;
  return { page, pieza: (name) => modules[`./${name}`] };
}
