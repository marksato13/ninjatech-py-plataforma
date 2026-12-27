// Compila «Mis tareas» con sus piezas reales y las sustituciones de cada prueba.
const PIEZAS = {
  datos: "ts", evidencia: "tsx", filtros: "tsx", github: "tsx", "grupos-github": "tsx", lista: "tsx", tarjeta: "tsx",
};

const estilos = { __esModule: true, default: new Proxy({}, { get: (_, clase) => String(clase) }) };

/**
 * @param load el compilador de la prueba: `load(archivo, módulos, ...extra)`.
 * @param src ruta a `src/` desde la prueba.
 * @param fixtures módulos simulados por nombre.
 * @param extra lo que la prueba pasa a su `load` después de los módulos, como su `createElement`.
 */
export function cargarMisTareas(load, src, fixtures, ...extra) {
  const modules = { "./mis-tareas.module.css": estilos, ...fixtures };
  if (!("@/lib/session-expired" in modules)) {
    modules["@/lib/session-expired"] = load(`${src}lib/session-expired.ts`, { "@/lib/auth": { clearSession() {} } });
  }
  const loaded = {};
  for (const [name, ext] of Object.entries(PIEZAS)) {
    const get = () => loaded[name] ??= load(`${src}components/tasks/mis-tareas/${name}.${ext}`, modules, ...extra);
    for (const path of [`./${name}`, `@/components/tasks/mis-tareas/${name}`]) Object.defineProperty(modules, path, { get });
  }
  return load(`${src}app/(admin)/dashboard/mis-tareas/page.tsx`, modules, ...extra);
}
