// D-01: las fechas se muestran en hora de Lima, aunque el equipo use otra zona.
// La zona se fija al arrancar el proceso, así que se ejecuta una vez por zona:
//   for z in America/Lima UTC Europe/Madrid; do TZ=$z node --test tests/fechas-lima.mjs; done
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { cargarRequisitos } from "./soporte/requisitos.mjs";
import { compileFunction } from "node:vm";
import { estados } from "./soporte/estados.mjs";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");
const ts = require("typescript");

function load(file, fixtures = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL("../src/" + file, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, (name) => fixtures[name] ?? estados[name] ?? require(name));
  return exports;
}

const etiquetas = load("components/portal/etiquetas.ts");
const { QK } = load("lib/query-keys.ts", { "@/lib/auth": {} });
const shared = {
  "@/components/portal/etiquetas": etiquetas,
  "@/lib/api": {}, "@/lib/alerts": {}, "@/lib/query-keys": { QK },
  "@/components/ui/modal": { Modal: () => null },
  "next/link": ({ href, children }) => React.createElement("a", { href }, children),
};
const { DecisionDocumento } = load("components/portal/decision-documento.tsx", shared);
// D-18: la solicitud de cambio vive en piezas dentro de components/tickets/cambio/.
const css = new Proxy({}, { get: (_, key) => String(key) });
const cambioDatos = load("components/tickets/cambio/datos.ts");
const cambioComunes = load("components/tickets/cambio/comunes.tsx", { ...shared, "./datos": cambioDatos, "./cambio.module.css": { default: css } });
const { AvisoGarantia } = cambioComunes;
const { CambioCliente } = load("components/tickets/cambio/cliente.tsx", {
  ...shared, "./datos": cambioDatos, "./comunes": cambioComunes, "./cambio.module.css": { default: css },
});
const { Requisitos } = cargarRequisitos(load, {
  ...shared, "@/lib/api/requisitos": {},
  "@/components/proyectos/evidencias": { useProjectEvidence: () => ({ query: {}, items: [] }) },
});
// Pruebas de aceptación está en piezas (D-16): se cargan con los mismos módulos falsos.
const uat = {
  ...shared, "@/lib/auth": { getStoredUser: () => ({ role: "client" }) },
  "./cobertura": { Cobertura: () => null, SelectorRequisitos: () => null }, "./uat.module.css": {},
};
for (const pieza of ["datos", "resumen", "caso", "edicion"]) uat[`./${pieza}`] = load(`components/uat/${pieza}.${pieza === "datos" ? "ts" : "tsx"}`, uat);
const { PruebasAceptacion } = load("components/uat/pruebas-aceptacion.tsx", uat);

// Hecho en Lima el 25 de diciembre a las 21:00. El servidor lo envía en UTC y sin zona.
const NOCHE_EN_LIMA = "2026-12-26T02:00:00";

function conDatos(datos, Componente, props) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, staleTime: Infinity } } });
  for (const [clave, valor] of datos) client.setQueryData(clave, valor);
  return renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, React.createElement(Componente, props)));
}

test("fecha() lee el instante como UTC y muestra el día de Lima", () => {
  assert.equal(etiquetas.fecha(NOCHE_EN_LIMA), "25 dic. 2026");
  assert.equal(etiquetas.fecha(`${NOCHE_EN_LIMA}Z`), "25 dic. 2026");
  assert.equal(etiquetas.fecha("2026-12-26T05:00:00"), "26 dic. 2026");
  assert.equal(etiquetas.fecha(""), "—");
  assert.equal(etiquetas.fecha(null), "—");
});

test("diaSinHora() conserva el día de un campo date, sin convertir de zona", () => {
  assert.equal(etiquetas.diaSinHora("2026-12-26"), "26 dic. 2026");
  assert.equal(etiquetas.diaSinHora("2026-09-01"), "01 set. 2026");
  assert.equal(etiquetas.diaSinHora(""), "—");
  assert.equal(etiquetas.diaSinHora(undefined), "—");
  assert.equal(etiquetas.diaSinHora("pronto"), "pronto");
});

test("la decisión sobre un documento muestra el día de Lima", () => {
  const html = renderToStaticMarkup(React.createElement(DecisionDocumento, {
    doc: { id: 1, version: 1, title: "Acta", expired: false, client_decision: "approved", client_decision_at: NOCHE_EN_LIMA },
    esCliente: true,
    onDecidido: () => {},
  }));
  assert.match(html, /Aprobado por el cliente · 25 dic\. 2026/);
});

test("la solicitud de cambio: estimación y decisión en Lima, garantía con su propio día", () => {
  const ticket = {
    id: 7, title: "Reporte en PDF", kind: "cambio", status: "open",
    estimate_hours: 6, estimate_note: null, estimated_at: NOCHE_EN_LIMA,
    client_decision: "approved", client_decision_at: NOCHE_EN_LIMA, client_decision_note: null,
  };
  const html = conDatos([], CambioCliente, { ticket, onActualizado: () => {} });
  assert.match(html, /Estimado el 25 dic\. 2026/);
  assert.match(html, /Aprobó · 25 dic\. 2026/);

  // warranty_until es `date` en el servidor: el 26 sigue siendo el 26 en cualquier zona.
  const garantia = renderToStaticMarkup(React.createElement(AvisoGarantia, {
    ticket: { kind: "incidencia", warranty_until: "2026-12-26" },
  }));
  assert.match(garantia, /En garantía hasta 26 dic\. 2026/);
});

test("la versión de requisitos aprobada muestra el día de Lima", () => {
  const vista = {
    project_id: 317, can_write: false, can_send: false, can_decide: false,
    approval: { phase: "planificacion", representative_assigned: true, status: "approved" },
    approved_number: 1,
    versions: [{ id: 80, number: 1, status: "aprobado", items: [], decided_at: NOCHE_EN_LIMA }],
  };
  const html = conDatos([[QK.levantamiento(317), vista]], Requisitos, { projectId: 317, modo: "cliente" });
  assert.match(html, /· 25 dic\. 2026/);
  assert.doesNotMatch(html, /26 dic/);
});

test("el caso de aceptación aprobado muestra el día de Lima", () => {
  const vista = {
    project_id: 317, can_manage: false, can_decide: false,
    summary: { total: 1, aprobado: 1, pendiente: 0, observado: 0, ready_for_signoff: false },
    cases: [{
      id: 3, position: 1, title: "Entrar al portal", steps: "Abrir", expected: "Entra",
      status: "aprobado", decided_at: NOCHE_EN_LIMA, client_note: null, requirement_codes: [],
    }],
  };
  const html = conDatos([[QK.acceptance(317), vista]], PruebasAceptacion, { projectId: 317, modo: "cliente" });
  assert.match(html, /Entrar al portal/);
  assert.match(html, /· 25 dic\. 2026/);
  assert.doesNotMatch(html, /26 dic/);
});
