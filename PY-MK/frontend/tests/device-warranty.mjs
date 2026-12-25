import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import { estados } from "./soporte/estados.mjs";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

function load(file, fixtures) {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file, compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])(name => fixtures[name] ?? estados[name] ?? require(name), exports);
  return exports;
}

const auth = { getStoredUser: () => ({ role: "admin" }) };
const { QK } = load("lib/query-keys.ts", { "@/lib/auth": auth });

function find(node, match) {
  if (!React.isValidElement(node)) return;
  if (match(node)) return node.props;
  if (typeof node.type === "function") return find(node.type(node.props), match);
  for (const child of React.Children.toArray(node.props.children)) {
    const result = find(child, match);
    if (result) return result;
  }
}

// La página y el cliente de dispositivos son reales. Cada prueba conserva su inventario en memoria.
function inventory(devices = []) {
  const state = [], requests = [], invalidations = [];
  let cursor;
  const api = load("lib/api/devices.ts", {
    "./client": { request(path, { method, body }) {
      const values = JSON.parse(body);
      requests.push({ path, method, values });
      const device = { id: 17, ...values };
      devices = [device];
      return device;
    } },
  });
  const Page = load("app/(admin)/dashboard/devices/page.tsx", {
    react: {
      useState(initial) {
        const i = cursor++;
        if (!(i in state)) state[i] = initial;
        return [state[i], next => { state[i] = typeof next === "function" ? next(state[i]) : next; }];
      },
    },
    "@tanstack/react-query": {
      useQuery: ({ queryKey }) => ({ data: queryKey[0] === "devices" ? devices : [] }),
      useQueryClient: () => ({ invalidateQueries: ({ queryKey }) => invalidations.push(queryKey) }),
    },
    "@/lib/api": api,
    "@/lib/query-keys": { QK },
    "@/lib/auth": auth,
    "@/lib/alerts": { notifySuccess() {}, notifyError: assert.fail },
    "@/lib/capsulas": { capsulaActiva: () => false },
    "@/lib/role-utils": { getStatusBadgeClass: () => "badge-active" },
    "@/lib/labels": { getDeviceStatusLabel: () => "Activo" },
    "@/components/ui/marca-icono": {},
    "@/components/ui/modal": { Modal: ({ isOpen, children }) => isOpen ? children : null },
    "@/components/devices/renewal-report": { RenewalReport: () => null },
    "@/components/devices/network-topology": {},
    "@/components/devices/config-visualizer": {},
  }).default;
  function render() { cursor = 0; return Page(); }
  const field = () => find(render(), n => n.type === "input" && n.props.name === "warranty_expires_at");
  return {
    requests, invalidations, field,
    html: () => renderToStaticMarkup(render()),
    click: label => find(render(), n => n.type === "button" && n.props.children === label).onClick(),
    hostname: value => find(render(), n => n.props["aria-label"] === "Hostname").onChange({ target: { value } }),
    setDate: value => field().onChange({ target: { value } }),
    save: () => find(render(), n => n.type === "form").onSubmit({ preventDefault() {} }),
  };
}

test("Alta de activo con garantía opcional, sin hora ni desfase y sin arrastrar la fecha al alta siguiente", async () => {
  const page = inventory();
  page.click("Agregar activo");
  assert.match(page.html(), /Último día de garantía \(opcional\)/);
  assert.equal(page.field().type, "date");
  assert.equal(page.field().value, "");
  assert.ok(!page.field().required);
  page.hostname("Equipo 17");
  page.setDate("2028-02-29");
  await page.save();
  assert.equal(page.requests[0].method, "POST");
  assert.equal(page.requests[0].values.warranty_expires_at, "2028-02-29");
  assert.match(page.html(), /<time dateTime="2028-02-29">29\/02\/2028<\/time>/);
  assert.deepEqual(page.invalidations.map(key => key[0]), ["devices", "alerts"]);
  page.click("Agregar activo");
  assert.equal(page.field().value, "");
  page.hostname("Equipo 18");
  await page.save();
  assert.equal(page.requests[1].values.warranty_expires_at, null);
});

test("Editar conserva y renueva el día calendario. Quitar fecha envía null y oculta la garantía", async () => {
  const page = inventory([{ id: 17, hostname: "Equipo 17", status: "active", warranty_expires_at: "2026-01-01" }]);
  page.click("Editar");
  assert.equal(page.field().value, "2026-01-01");
  page.setDate("2027-01-01");
  await page.save();
  assert.equal(page.requests[0].path, "/devices/17");
  assert.equal(page.requests[0].method, "PATCH");
  assert.equal(page.requests[0].values.warranty_expires_at, "2027-01-01");
  assert.match(page.html(), /01\/01\/2027/);
  page.click("Editar");
  assert.equal(page.field().value, "2027-01-01");
  page.click("Quitar fecha");
  assert.equal(page.field().value, "");
  await page.save();
  assert.equal(page.requests[1].values.warranty_expires_at, null);
  assert.doesNotMatch(page.html(), /Garantía hasta|01\/01\/2027/);
  assert.deepEqual(page.invalidations.map(key => key[0]), ["devices", "alerts", "devices", "alerts"]);
});
