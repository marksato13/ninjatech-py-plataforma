import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const query = require("@tanstack/react-query");
const base = "app/(admin)/dashboard/risks/";

function load(file, fixtures = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL("../src/" + file, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, name => fixtures[name] ?? require(name));
  return exports;
}

const { QK } = load("lib/query-keys.ts", { "@/lib/auth": { getStoredUser: () => ({ id: 13 }) } });
const apiWith = request => load("lib/api/risks.ts", { "./client": { request } });
const button = load("components/ui/button.tsx");
const heatmap = [{ likelihood: 5, impact: 5, risks: [
  { id: 1, client_id: 7, title: "Almacén", residual_score: 6 },
  { id: 2, client_id: 7, title: "Inventario", residual_score: 5 },
  { id: 3, client_id: 7, title: "Pedidos", residual_score: 7 },
  { id: 4, client_id: 7, title: "Cobros", residual_score: null },
  { id: 5, client_id: 8, title: "Despacho", residual_score: 4 },
] }];

test("el umbral usa GET y PUT por cliente, valida los límites y envía únicamente el entero", async () => {
  const calls = [];
  const api = apiWith(async (url, options) => {
    const body = options && JSON.parse(options.body);
    calls.push([url, options?.method ?? "GET", body]);
    return { client_id: 7, threshold: body?.threshold ?? null };
  });
  const path = "/risks/clients/7/threshold";
  assert.deepEqual(await api.getRiskThreshold(7), { client_id: 7, threshold: null });
  for (const threshold of [0, 26, 1.5, "", "5", true, null, undefined]) {
    await assert.rejects(api.updateRiskThreshold(7, { threshold }));
  }
  for (const threshold of [1, 25]) {
    assert.deepEqual(await api.updateRiskThreshold(7, { threshold, status: "accepted", client_id: 8 }),
      { client_id: 7, threshold });
  }
  assert.deepEqual(calls, [[path, "GET", undefined], [path, "PUT", { threshold: 1 }], [path, "PUT", { threshold: 25 }]]);
});

test("una respuesta incompleta, fuera de rango o de otro cliente no confirma el umbral", async () => {
  for (const response of [{}, { client_id: 8, threshold: 5 }, { client_id: 7, threshold: 26 }, { client_id: 7 }]) {
    const api = apiWith(async () => response);
    await assert.rejects(api.getRiskThreshold(7));
    await assert.rejects(api.updateRiskThreshold(7, { threshold: 5 }));
  }
  const api = apiWith(async () => ({ client_id: 7, threshold: null }));
  await assert.rejects(api.updateRiskThreshold(7, { threshold: 5 }));
});

function panel() {
  const cache = new query.QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const reads = [];
  let role, level;
  const { RiskThreshold } = load(base + "risk-threshold.tsx", {
    "@/components/ui/button": button, "@/lib/alerts": {}, "@/lib/session-expired": {},
    "@/lib/api": {}, "@/lib/api/risks": apiWith(() => assert.fail("Solo se debe leer la caché")),
    "@/lib/query-keys": { QK },
    "@/lib/hooks/use-mi-acceso": {
      useMiAcceso: () => ({ cargado: true, nivelDeRuta: path => path === "/dashboard/risks" && level }),
    },
    "@tanstack/react-query": {
      ...query,
      useQuery(options) {
        if (options.queryKey[0] === "me") return { data: { id: 13, role } };
        reads.push(options.queryKey);
        return new query.QueryObserver(cache, options).getCurrentResult();
      },
    },
  });
  function render(id = 7, access = "write", viewerRole = "admin") {
    role = viewerRole;
    level = access;
    return renderToStaticMarkup(React.createElement(query.QueryClientProvider, { client: cache },
      React.createElement(RiskThreshold, { client: { id, company_name: "Planta " + id }, heatmap })));
  }
  return { cache, reads, render };
}

test("compara únicamente el residual de cada riesgo del cliente y considera la igualdad dentro del límite", () => {
  const { cache, render } = panel();
  cache.setQueryData(QK.riskThreshold(7, 13), { client_id: 7, threshold: 6 });
  const html = render();
  assert.match(html, /Almacén.*Residual 6.*Dentro del límite/);
  assert.match(html, /Inventario.*Residual 5.*Dentro del límite/);
  assert.match(html, /Pedidos.*Residual 7.*Requiere tratamiento/);
  assert.match(html, /Cobros.*Sin puntaje residual/);
  assert.equal(html.match(/Dentro del límite/g).length, 2);
  assert.equal(html.match(/Requiere tratamiento/g).length, 1);
  assert.doesNotMatch(html, /Despacho/);
});

test("cambiar de cliente o usuario separa la caché y un umbral sin definir no clasifica riesgos", () => {
  const { cache, render } = panel();
  cache.setQueryData(QK.riskThreshold(7, 13), { client_id: 7, threshold: 6 });
  cache.setQueryData(QK.riskThreshold(8, 22), { client_id: 8, threshold: 2 });
  assert.match(render(8), /Consultando el umbral/);
  cache.setQueryData(QK.riskThreshold(8, 13), { client_id: 8, threshold: null });
  const html = render(8);
  assert.match(html, /Sin definir/);
  assert.match(html, /Despacho.*Residual 4.*Sin umbral/);
  assert.doesNotMatch(html, /Almacén|Dentro del límite|Requiere tratamiento/);
});

test("el editor desaparece al revocar escritura y el permiso denegado impide consultar el umbral", () => {
  const { cache, reads, render } = panel();
  cache.setQueryData(QK.riskThreshold(7, 13), { client_id: 7, threshold: 6 });
  for (const role of ["admin", "super_admin"]) {
    assert.match(render(7, "write", role), /Guardar umbral/);
    assert.doesNotMatch(render(7, "read", role), /Guardar umbral|<input/);
  }
  const collaborator = render(7, "write", "collaborator");
  assert.match(collaborator, /Dentro del límite/);
  assert.doesNotMatch(collaborator, /Guardar umbral|<input/);
  reads.length = 0;
  for (const denied of [render(7, "none"), render(7, "write", "client"), render(7, "write", "partner")]) {
    assert.doesNotMatch(denied, /Almacén|Guardar umbral/);
  }
  assert.deepEqual(reads, []);
});

test("una lectura fallida ofrece reintento sin exponer el dato anterior ni el editor", async () => {
  const { cache, render } = panel();
  const queryKey = QK.riskThreshold(7, 13);
  cache.setQueryData(queryKey, { client_id: 7, threshold: 6 });
  await assert.rejects(cache.fetchQuery({ queryKey, staleTime: 0, queryFn: async () => { throw new Error("404"); } }));
  const html = render();
  assert.match(html, /Reintentar/);
  assert.doesNotMatch(html, /Dentro del límite|Requiere tratamiento|Guardar umbral/);
});

test("Todos los clientes mantiene el mapa inherente y no monta el editor ni compara con un umbral común", () => {
  const cache = new query.QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  cache.setQueryData(QK.clients(), [{ id: 7, company_name: "Planta Sur" }, { id: 8, company_name: "Planta Norte" }]);
  cache.setQueryData(QK.riskHeatmap(), heatmap);
  const Page = load(base + "page.tsx", {
    "@/lib/api": { ...apiWith(() => assert.fail("El SSR no debe hacer solicitudes")), getClients: () => [] },
    "@/lib/capsulas": { capsulaActiva: () => false }, "@/lib/alerts": {}, "@/lib/query-keys": { QK },
    "@/components/ui/button": button, "@/components/ui/chip-picker": { ChipPicker: () => null },
    "@/components/ui/scale-picker": { ScalePicker: () => null }, "@/components/ui/severity-badge": { SeverityBadge: () => null },
    "@/components/ui/severity": load("components/ui/severity.ts"),
    "./asset-dialog": { AssetDialog: () => null }, "./risk-dialog": { RiskDialog: () => null },
    "./asset-list": { AssetList: () => null },
    "./risk-threshold": { RiskThreshold: () => assert.fail("La vista global no debe consultar un umbral") },
    "./risk-treatment": { RiskTreatment: () => assert.fail("La vista global no monta el tratamiento por cliente") },
    "@/lib/auth": { getStoredUser: () => ({ id: 13, role: "admin" }) },
  }).default;
  const html = renderToStaticMarkup(React.createElement(query.QueryClientProvider, { client: cache }, React.createElement(Page)));
  assert.match(html, /Selecciona un cliente para consultar su umbral/);
  assert.match(html, /Almacén/);
  assert.match(html, /Despacho/);
  assert.equal(html.match(/role="cell"/g).length, 25);
  assert.match(html, /Probabilidad 5, impacto 5: Crítico/);
  assert.doesNotMatch(html, /Dentro del límite|Requiere tratamiento|Guardar umbral/);
});

test("borrar un activo avisa de los riesgos que se van con él y espera a conocerlos", () => {
  const asset = { id: 4, client_id: 7, name: "Servidor", asset_type: "hardware", business_value: 5 };
  const props = [];
  const { AssetList } = load(base + "asset-list.tsx", {
    "@/components/ui/button": { Button: (p) => { props.push(p); return null; } },
    "@/components/ui/empty-state": { EmptyState: () => "Sin activos" },
    "@/components/ui/severity": load("components/ui/severity.ts"),
    "@/components/ui/severity-badge": { SeverityBadge: () => null },
    "@/lib/api": {}, "./asset-dialog": { ASSET_TYPES: { hardware: "Hardware" } },
    "@/lib/alerts": { confirmDelete: async (o) => { asked.push(o); return false; } },
  });
  const asked = [];
  const client = new query.QueryClient();
  const render = (risksOf) => {
    props.length = 0;
    return renderToStaticMarkup(React.createElement(query.QueryClientProvider, { client },
      React.createElement(AssetList, { assets: [asset], clientName: () => "Planta Sur", risksOf, onEdit() {} })));
  };
  assert.match(render(undefined), /Servidor.*Planta Sur.*Hardware/);
  assert.equal(props.find((p) => p["aria-label"] === "Eliminar Servidor").disabled, true);
  for (const [count, text] of [[0, /No tiene riesgos/], [1, /también se eliminará su riesgo/i], [3, /también se eliminarán sus 3 riesgos/i]]) {
    render(() => count);
    props.find((p) => p["aria-label"] === "Eliminar Servidor").onClick();
    assert.match(asked.at(-1).text, text);
  }
});
