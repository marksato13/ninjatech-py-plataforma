import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module, { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
function compile(file) {
  return ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText;
}
const sessionFile = path.resolve(__dirname, '../src/lib/session-expired.ts');
const session = new Module(sessionFile);
session.require = () => ({});
session._compile(compile(sessionFile), sessionFile);
const { ApiError, SessionExpiredError } = session.exports;

// Piezas reales de la pantalla: se compilan con el mismo `require` simulado para que
// compartan el estado de prueba, los botones capturados y la API falsa.
const SRC = path.resolve(__dirname, '../src');
const REALES = ['components/portal/documentos/', 'components/ui/query-state', 'components/ui/button', 'components/ui/empty-state', 'components/ui/icon-container'];
function resolver(name, parent) {
  const base = name.startsWith('@/') ? path.join(SRC, name.slice(2)) : name.startsWith('.') ? path.resolve(path.dirname(parent), name) : null;
  if (!base) return null;
  const rel = path.relative(SRC, base).split(path.sep).join("/");
  if (!REALES.some((prefix) => rel.startsWith(prefix))) return null;
  return ['.tsx', '.ts', ''].map((ext) => base + ext).find((file) => fs.existsSync(file) && fs.statSync(file).isFile());
}

async function renderScenario(failed = [], role = 'client', scenario) {
  const failures = new Map(failed.map(name => [name, new Error(`Fallo simulado: ${name}`)]));
  const values = {
    getMe: { role },
    getProjectDocs: [{ id: 1, project_id: 8, doc_type_id: 21, title: 'Documento conservado', status: 'active', preview_md: 'Resumen', file_url: '/archivo' }],
    getProjects: [{ id: 8, name: 'Proyecto visible' }],
    getDocTypes: [{ id: 21, name: 'Acta', is_active: true }],
  };
  const calls = [];
  const api = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, async () => {
    calls.push(name);
    if (failures.has(name)) throw failures.get(name);
    return value;
  }]));
  const queries = new Map();
  const results = new Map();
  const file = path.resolve(__dirname, '../src/app/(portal)/portal/documents/page.tsx');
  const state = [];
  let hook = 0;
  const buttons = new Map();
  const fields = new Map();
  const cache = new Map();
  const modals = new Map();
  function requireFor(parent) {
    return name => {
      if (name.endsWith('.module.css')) return { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) };
      const real = resolver(name, parent);
      if (real) return load(real);
      if (name === '@/lib/session-expired') return session.exports;
      if (name === '@/components/ui/modal') return {
        Modal: ({ isOpen, title, children, onClose }) => {
          if (isOpen) modals.set(title, onClose);
          return isOpen ? React.createElement('dialog', { open: true, title }, children) : null;
        },
      };
      if (name === 'react') return {
        ...React,
        useState(initial) {
          const index = hook++;
          if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
          return [state[index], value => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
        },
      };
      if (name === 'react/jsx-runtime') {
        const runtime = require(name);
        const jsx = (type, props, key) => {
          if (type === 'button' && typeof props.children === 'string' && !buttons.has(props.children)) buttons.set(props.children, props.onClick);
          if (['input', 'select', 'textarea'].includes(type) && props['aria-label']) fields.set(props['aria-label'], props.onChange);
          return runtime.jsx(type, props, key);
        };
        return { ...runtime, jsx, jsxs: (type, props, key) => runtime.jsxs(type, props, key) };
      }
      if (name === '@/lib/api') return api;
      if (name === '@/lib/query-keys') return { QK: { projects: () => ['projects'], docTypes: () => ['doc-types'], portalDocuments: () => ['portal-documents'], projectDocs: () => ['project-docs'] } };
      if (name === '@tanstack/react-query') return {
        useQuery: query => {
          const key = JSON.stringify(query.queryKey);
          queries.set(key, query.queryFn);
          return { isLoading: true, ...results.get(key), refetch: () => run(key) };
        },
        useQueryClient: () => ({ invalidateQueries() {}, setQueryData() {} }),
      };
      if (name.startsWith('@/')) return new Proxy({}, { get: () => () => null });
      return require(name);
    };
  }
  function load(target) {
    if (cache.has(target)) return cache.get(target).exports;
    const loaded = new Module(target);
    loaded.filename = target;
    loaded.paths = Module._nodeModulePaths(__dirname);
    loaded.require = requireFor(target);
    cache.set(target, loaded);
    loaded._compile(compile(target), target);
    return loaded.exports;
  }
  const page = load(file);
  const render = () => {
    hook = 0;
    buttons.clear();
    fields.clear();
    modals.clear();
    return renderToStaticMarkup(React.createElement(page.default));
  };
  async function run(key) {
    try { results.set(key, { ...results.get(key), data: await queries.get(key)(), isLoading: false, isError: false, error: null }); }
    catch (error) { results.set(key, { ...results.get(key), error, isLoading: false, isError: true }); }
  }
  render();
  const refresh = () => Promise.all([...queries.keys()].map(run));
  await refresh();
  const type = (label, value) => fields.get(label)({ target: { value } });
  if (scenario) return scenario({ failures, refresh, render, buttons, type, calls, modals });
  return render();
}

for (const failed of [['getProjects'], ['getDocTypes'], ['getProjects', 'getDocTypes']]) {
  test(`Conserva documentos con fallo de ${failed.join(' y ')}`, async () => {
    const html = await renderScenario(failed);
    assert.match(html, /Documento conservado/);
    assert.match(html, /Ver documento/);
    assert.match(html, /Descargar/);
    assert.match(html, /Los documentos siguen disponibles/);
    assert.match(html, /<button[^>]*disabled[^>]*aria-describedby="dossier-scope"/);
    assert.doesNotMatch(html, /Aún no hay documentos/);
    assert.doesNotMatch(html, />Editar</);
    for (const [api, label] of [['getProjects', 'proyecto'], ['getDocTypes', 'tipo']]) {
      const select = html.match(new RegExp(`<select[^>]*aria-label="Filtrar por ${label}"[^>]*>`))[0];
      assert.equal(select.includes('disabled'), failed.includes(api));
    }
  });
}
for (const failure of ['getMe', 'getProjectDocs']) {
  test(`El fallo principal ${failure} no se presenta como vacío`, async () => {
    const html = await renderScenario([failure]);
    assert.match(html, new RegExp(`Fallo simulado: ${failure}`));
    assert.doesNotMatch(html, /Documento conservado|Aún no hay documentos/);
  });
}
test('Gestión habilitada con catálogos completos', async () => {
  const html = await renderScenario([], 'collaborator');
  assert.match(html, /Proyecto visible/);
  assert.match(html, /Acta/);
  assert.match(html, /<button[^>]*(?<!disabled="")>Editar<\/button>/);
  assert.doesNotMatch(html.match(/<button[^>]*>Editar<\/button>/)[0], /disabled/);
});
test('Gestión bloqueada sin catálogo para colaborador', async () => {
  const html = await renderScenario(['getDocTypes'], 'collaborator');
  assert.match(html.match(/<button[^>]*>Editar<\/button>/)[0], /disabled/);
  assert.match(html.match(/<button[^>]*>Nuevo documento<\/button>/)[0], /disabled/);
});

for (const [label, error] of [
  ['red', new TypeError('Sin conexión')],
  ['503', new ApiError('Servicio no disponible', 503)],
]) {
  test(`Conserva la lista tras fallo de ${label} y permite reintentar`, async () => {
    await renderScenario([], 'client', async ({ failures, refresh, render, buttons }) => {
      assert.match(render(), /Documento conservado/);
      failures.set('getProjectDocs', error);
      await refresh();
      const html = render();
      assert.match(html, /role="alert"/);
      assert.match(html, /últimos documentos cargados/);
      assert.match(html, /Documento conservado/);
      assert.match(html, /<button[^>]*disabled[^>]*aria-describedby="dossier-scope"/);
      failures.clear();
      buttons.get('Reintentar')();
      await new Promise(resolve => setImmediate(resolve));
      assert.doesNotMatch(render(), /role="alert"|Reintentar/);
    });
  });
}

for (const [label, source, error] of [
  ['401', 'getMe', new ApiError('Acceso rechazado', 401)],
  ['403', 'getProjectDocs', new ApiError('Acceso rechazado', 403)],
  ['sesión expirada', 'getProjectDocs', new SessionExpiredError()],
  ['catálogo denegado', 'getDocTypes', new ApiError('Acceso rechazado', 403)],
  ['404', 'getProjectDocs', new ApiError('No disponible', 404)],
]) {
  test(`Oculta lista, descarga y vista previa abierta tras ${label}`, async () => {
    await renderScenario([], 'client', async ({ failures, refresh, render, buttons }) => {
      render();
      buttons.get('Ver documento')();
      assert.match(render(), /<dialog[^>]*title="Documento conservado"/);
      failures.set(source, error);
      if (source === 'getProjectDocs') failures.set('getMe', new TypeError('Sin conexión'));
      await refresh();
      const html = render();
      assert.ok(html.includes(error.message));
      assert.doesNotMatch(html, /Documento conservado|doc-card|<dialog|Aún no hay documentos/);
      assert.match(html, /<button[^>]*disabled[^>]*aria-describedby="dossier-scope"/);
    });
  });
}

const settle = () => new Promise(resolve => setImmediate(resolve));

for (const [api, aviso] of [['getProjects', 'la lista de proyectos'], ['getDocTypes', 'el catálogo de tipos']]) {
  test(`Reintenta solo ${api} tras su fallo, sin perder los documentos`, async () => {
    await renderScenario([api], 'client', async ({ failures, render, buttons, calls }) => {
      let html = render();
      assert.match(html, new RegExp(`No se pudo cargar ${aviso}`));
      assert.match(html, /Documento conservado/);
      failures.clear();
      calls.length = 0;
      buttons.get('Reintentar')();
      await settle();
      assert.deepEqual(calls, [api]);
      html = render();
      assert.doesNotMatch(html, /role="alert"|Reintentar/);
      assert.match(html, /Documento conservado/);
    });
  });
}

test('Lo escrito en el formulario se conserva si falla la lista de tipos', async () => {
  await renderScenario([], 'collaborator', async ({ failures, refresh, render, buttons, type }) => {
    render();
    buttons.get('Nuevo documento')();
    render();
    type('Título', 'Acta de cierre');
    type('Resumen corto', 'Firmada por ambas partes');
    failures.set('getDocTypes', new TypeError('Sin conexión'));
    await refresh();
    let html = render();
    assert.match(html, /No se pudo cargar el catálogo de tipos/);
    assert.match(html, /Documento conservado/);
    assert.match(html, /<dialog[^>]*title="Nuevo documento"/);
    assert.match(html, /value="Acta de cierre"/);
    assert.match(html, /value="Firmada por ambas partes"/);
    failures.clear();
    buttons.get('Reintentar')();
    await settle();
    html = render();
    assert.doesNotMatch(html, /No se pudo cargar el catálogo/);
    assert.match(html, /value="Acta de cierre"/);
  });
});

test('Cerrar el formulario sin querer guarda el borrador; Cancelar lo descarta', async () => {
  await renderScenario([], 'collaborator', async ({ render, buttons, type, modals }) => {
    render();
    buttons.get('Nuevo documento')();
    render();
    type('Título', 'Borrador a medias');
    modals.get('Nuevo documento')();
    assert.doesNotMatch(render(), /<dialog[^>]*title="Nuevo documento"/);
    buttons.get('Nuevo documento')();
    assert.match(render(), /value="Borrador a medias"/);
    buttons.get('Cancelar')();
    render();
    buttons.get('Nuevo documento')();
    assert.doesNotMatch(render(), /Borrador a medias/);
  });
});

test('Editar otro documento no mezcla el borrador de uno nuevo', async () => {
  await renderScenario([], 'collaborator', async ({ render, buttons, modals }) => {
    render();
    buttons.get('Editar')();
    assert.match(render(), /value="Documento conservado"/);
    modals.get('Editar documento')();
    render();
    buttons.get('Nuevo documento')();
    const html = render();
    assert.match(html, /<dialog[^>]*title="Nuevo documento"/);
    assert.doesNotMatch(html, /value="Documento conservado"/);
  });
});

test('Sin resultados ofrece quitar los filtros', async () => {
  await renderScenario([], 'client', async ({ render, buttons, type }) => {
    render();
    type('Buscar en título, resumen o vista previa', 'nada parecido');
    let html = render();
    assert.match(html, /Ningún documento con estos filtros/);
    assert.doesNotMatch(html, /Aún no hay documentos/);
    buttons.get('Quitar filtros')();
    html = render();
    assert.match(html, /Documento conservado/);
  });
});
