// D-10: cada bloque de la ficha de proyecto avisa de su propio fallo y se reintenta sin
// recargar la ficha. Un bloque caído no oculta a los demás, un 403 no ofrece reintentar
// y varios fallos a la vez no llenan la ficha de alertas.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const React = require("react");
const runtime = require("react/jsx-runtime");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");
const h = React.createElement;

function compile(file, modules) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => {
    if (name in modules) return modules[name];
    // Las demás piezas de la ficha no importan aquí: se dibujan vacías.
    if (name.startsWith("@/")) return new Proxy({}, { get: () => () => null });
    return require(name);
  }, exports);
  return exports;
}

const session = compile("lib/session-expired.ts", { "@/lib/auth": { clearSession() {} } });
const { ApiError } = session;
const corte = () => new TypeError("Failed to fetch");

/**
 * Monta las piezas con una consulta falsa por clave. `queries[clave]` es `{ data, error }`.
 * Devuelve el HTML, qué claves se reintentaron y los botones «Reintentar» en orden.
 */
function montar(queries) {
  const refetched = [];
  const retries = [];
  const modules = {
    "next/link": { __esModule: true, default: ({ href, children }) => h("a", { href }, children) },
    "@/lib/session-expired": session,
    "@/lib/query-keys": { QK: new Proxy({}, { get: (_, key) => (...args) => [key, ...args] }) },
    "@/lib/labels": {
      EVIDENCE_STEPS: ["design"], EVIDENCE_STEP_LABELS: { design: "Diseño" },
      getDocStatusLabel: (s) => s, getProjectStatusLabel: (s) => s,
    },
    "@/components/ui/modal": { Modal: ({ isOpen = true, children }) => (isOpen ? h("dialog", null, children) : null) },
    "./project-info": { fechaDia: () => "01/01/2026" },
    "@tanstack/react-query": {
      useQueryClient: () => ({}),
      useMutation: () => ({ isPending: false }),
      useQuery: ({ queryKey, enabled = true }) => {
        const [key] = queryKey;
        const { data, error = null } = (enabled && queries[key]) || {};
        return {
          data, error, isError: Boolean(error), isLoading: false, isPending: !data && !error,
          isSuccess: Boolean(data) && !error, isFetching: false, refetch: () => { refetched.push(key); },
        };
      },
    },
  };
  modules["@/components/ordenes/estado-detalle"] = compile("components/ordenes/estado-detalle.tsx", modules);
  modules["@/components/proyectos/aviso-bloque"] = compile("components/proyectos/aviso-bloque.tsx", {
    ...modules,
    "react/jsx-runtime": {
      ...runtime,
      jsx(type, props, key) {
        if (type === "button" && props.children === "Reintentar") retries.push(props.onClick);
        return runtime.jsx(type, props, key);
      },
    },
  });
  const pieza = (file) => compile(`components/proyectos/${file}.tsx`, modules);
  return { pieza, refetched, retries };
}

const bloques = [
  { file: "project-documents", name: "ProjectDocuments", key: "projectDocs", que: "los documentos", props: { canUploadDocs: false } },
  { file: "project-recommendations", name: "ProjectRecommendations", key: "projectRecommendations", que: "las recomendaciones", props: { canEdit: true } },
  { file: "project-skills", name: "ProjectSkills", key: "projectSkills", que: "los requerimientos", props: { canEdit: false } },
  { file: "proyectos-relacionados", name: "ProyectosRelacionados", key: "relatedProjects", que: "los proyectos relacionados", props: {} },
  { file: "relaciones", name: "RelacionesProyecto", key: "projectLinks", que: "las relaciones", props: {} },
  { file: "evidencias", name: "Evidencias", key: "projectEvidence", que: "las evidencias", props: { modo: "equipo" } },
];

for (const { file, name, key, que, props } of bloques) {
  test(`${name}: un corte avisa en el bloque y reintenta solo su consulta`, () => {
    const { pieza, refetched, retries } = montar({ [key]: { error: corte() }, projects: { data: [] } });
    const html = renderToStaticMarkup(h(pieza(file)[name], { projectId: 3, ...props }));
    assert.match(html, new RegExp(`No se pudieron cargar ${que}\\.`));
    assert.doesNotMatch(html, /role="alert"/);
    assert.equal(retries.length, 1);
    retries[0]();
    assert.deepEqual(refetched, [key]);
  });

  test(`${name}: un 403 dice que no hay acceso y no ofrece reintentar`, () => {
    const { pieza, retries } = montar({ [key]: { error: new ApiError("Detalle interno", 403) }, projects: { data: [] } });
    const html = renderToStaticMarkup(h(pieza(file)[name], { projectId: 3, ...props }));
    assert.match(html, new RegExp(`No tienes acceso a ${que}\\.`));
    assert.doesNotMatch(html, /Reintentar|Detalle interno/);
    assert.equal(retries.length, 0);
  });
}

test("Un bloque caído no oculta a los demás de la pestaña", () => {
  const { pieza } = montar({
    projectLinks: { error: corte() },
    projects: { data: [{ id: 8, name: "Sede norte" }] },
    relatedProjects: { data: { same_client: [{ id: 8, name: "Sede norte" }], by_solution: [] } },
  });
  const { RelacionesProyecto } = pieza("relaciones");
  const { ProyectosRelacionados } = pieza("proyectos-relacionados");
  const html = renderToStaticMarkup(h(React.Fragment, null,
    h(RelacionesProyecto, { projectId: 3 }), h(ProyectosRelacionados, { projectId: 3 })));
  assert.match(html, /No se pudieron cargar las relaciones/);
  // El formulario de relaciones sigue, y el bloque vecino muestra sus datos.
  assert.match(html, /<option value="8">Sede norte<\/option>/);
  assert.match(html, /<h3>Proyectos relacionados<\/h3>.*Sede norte/s);
});

test("Varios bloques caídos a la vez: un aviso por bloque, cada uno con su nombre y sin alertas", () => {
  const { pieza, retries, refetched } = montar({
    projectDocs: { error: corte() }, projectRecommendations: { error: corte() }, projectSkills: { error: corte() },
    relatedProjects: { error: corte() }, projectLinks: { error: corte() }, projects: { data: [] },
  });
  const html = renderToStaticMarkup(h(React.Fragment, null, ...bloques.slice(0, 5).map(({ file, name, props }) =>
    h(pieza(file)[name], { key: name, projectId: 3, ...props }))));
  const avisos = [...html.matchAll(/No se pudieron cargar ([^.]+)\./g)].map(([, que]) => que);
  assert.deepEqual(avisos, ["los documentos", "las recomendaciones", "los requerimientos", "los proyectos relacionados", "las relaciones"]);
  assert.doesNotMatch(html, /role="alert"/);
  retries[2]();
  assert.deepEqual(refetched, ["projectSkills"]);
});

test("Cerrar paso: si falla un solo listado, se reintenta ese y no el otro", () => {
  const { pieza, retries, refetched } = montar({ projectDocs: { error: corte() }, docTypes: { data: [] } });
  const { CerrarPasoPlan } = pieza("plan-dialogos");
  const html = renderToStaticMarkup(h(CerrarPasoPlan, {
    projectId: 3, step: { title: "Entrega", closure_rule: "Con acta" }, needsDocument: false, busy: false,
    onClose() {}, onComplete() {},
  }));
  assert.match(html, /No se pudieron cargar los documentos disponibles/);
  // La nota sigue disponible mientras se reintenta.
  assert.match(html, /<textarea[^>]*placeholder="Qué se entregó"/);
  retries[0]();
  assert.deepEqual(refetched, ["projectDocs"]);
});
