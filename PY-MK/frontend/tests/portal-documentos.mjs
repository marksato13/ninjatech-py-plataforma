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

async function renderScenario(failed = [], role = 'client', scenario) {
  const failures = new Map(failed.map(name => [name, new Error(`Fallo simulado: ${name}`)]));
  const values = {
    getMe: { role },
    getProjectDocs: [{ id: 1, project_id: 8, doc_type_id: 21, title: 'Documento conservado', status: 'active', preview_md: 'Resumen', file_url: '/archivo' }],
    getProjects: [{ id: 8, name: 'Proyecto visible' }],
    getDocTypes: [{ id: 21, name: 'Acta', is_active: true }],
  };
  const api = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, async () => {
    if (failures.has(name)) throw failures.get(name);
    return value;
  }]));
  const queries = new Map();
  const results = new Map();
  const file = path.resolve(__dirname, '../src/app/(portal)/portal/documents/page.tsx');
  const state = [];
  let hook = 0;
  const buttons = new Map();
  const loaded = new Module(file);
  loaded.filename = file;
  loaded.paths = Module._nodeModulePaths(__dirname);
  loaded.require = name => {
    if (name === '@/lib/session-expired') return session.exports;
    if (name === '@/components/ui/modal') return {
      Modal: ({ isOpen, title, children }) => isOpen ? React.createElement('dialog', { open: true, title }, children) : null,
    };
    if (name === 'react') return {
      ...React,
      useState(initial) {
        const index = hook++;
        if (!(index in state)) state[index] = initial;
        return [state[index], value => { state[index] = value; }];
      },
    };
    if (name === 'react/jsx-runtime') {
      const runtime = require(name);
      return { ...runtime, jsx(type, props, key) {
        if (type === 'button') buttons.set(props.children, props.onClick);
        return runtime.jsx(type, props, key);
      } };
    }
    if (name === '@/lib/api') return api;
    if (name === '@/lib/query-keys') return { QK: { projects: () => ['projects'], docTypes: () => ['doc-types'], portalDocuments: () => ['portal-documents'] } };
    if (name === '@tanstack/react-query') return {
      useQuery: query => {
        const key = JSON.stringify(query.queryKey);
        queries.set(key, query.queryFn);
        return { isLoading: true, ...results.get(key), refetch: () => run(key) };
      },
      useQueryClient: () => ({ invalidateQueries() {} }),
    };
    if (name.startsWith('@/')) return new Proxy({}, { get: () => () => null });
    return require(name);
  };
  loaded._compile(compile(file), file);
  const render = () => {
    hook = 0;
    buttons.clear();
    return renderToStaticMarkup(React.createElement(loaded.exports.default));
  };
  async function run(key) {
    try { results.set(key, { data: await queries.get(key)(), isLoading: false, isError: false }); }
    catch (error) { results.set(key, { ...results.get(key), error, isLoading: false, isError: true }); }
  }
  render();
  const refresh = () => Promise.all([...queries.keys()].map(run));
  await refresh();
  if (scenario) return scenario({ failures, refresh, render, buttons });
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
