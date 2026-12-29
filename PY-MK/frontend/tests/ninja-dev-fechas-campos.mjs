// D-13: Sistemas y despliegues de Ninja Dev. Las fechas con hora se ven en hora de Lima y los
// días sin hora conservan su día, con el equipo en cualquier zona. Cada campo tiene nombre.
// La zona se fija al arrancar el proceso: se ejecuta con TZ=America/Lima, UTC y Europe/Madrid.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import { montar } from "./soporte/pantalla.mjs";

const require = createRequire(import.meta.url);
const ts = require("typescript");

function cargar(file, modules = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => modules[name] ?? require(name), exports);
  return exports;
}

const { fechaCorta, diasHasta, textoVence } = cargar("components/ninja-dev/etiquetas.ts");
const { limaAUtc, utcALima } = cargar("lib/hora-lima.ts");
const zona = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

test(`un instante se muestra en hora de Lima (equipo en ${zona})`, () => {
  assert.match(fechaCorta("2026-12-26T02:00:00"), /^25 dic\.? 2026.*9:00/);
  assert.match(fechaCorta("2026-12-26T05:00:00"), /^26 dic\.? 2026.*12:00/);
  assert.match(fechaCorta("2026-12-26T02:00:00Z"), /^25 dic\.? 2026/);
});

test(`un día sin hora conserva su día (equipo en ${zona})`, () => {
  assert.match(fechaCorta("2026-12-26"), /^26 dic\.? 2026$/);
  assert.match(fechaCorta("2027-01-01"), /^1 ene\.? 2027$/);
});

test("sin fecha se muestra una raya", () => {
  assert.equal(fechaCorta(null), "—");
  assert.equal(fechaCorta(""), "—");
  assert.equal(diasHasta(null), null);
});

test(`los días que faltan se cuentan desde hoy en Lima (equipo en ${zona})`, () => {
  const ahora = Date.now;
  // 26 dic, 03:00 UTC: en Lima aún es 25 de diciembre por la noche.
  Date.now = () => Date.parse("2026-12-26T03:00:00Z");
  try {
    assert.equal(diasHasta("2026-12-25"), 0);
    assert.equal(textoVence("2026-12-25"), "vence hoy");
    assert.equal(diasHasta("2026-12-26"), 1);
    assert.equal(diasHasta("2026-12-24"), -1);
    assert.equal(textoVence("2026-12-24"), "venció hace 1 d");
  } finally {
    Date.now = ahora;
  }
});

test(`la hora de un campo se lee y escribe en hora de Lima (equipo en ${zona})`, () => {
  assert.equal(limaAUtc("2026-12-25T22:00"), "2026-12-26T03:00:00");
  assert.equal(limaAUtc(""), null);
  assert.equal(utcALima("2026-12-26T03:00:00"), "2026-12-25T22:00");
  assert.equal(utcALima(null), "");
});

// ── Campos con nombre ──
const fixtures = {
  "next/navigation": { useRouter: () => ({ push() {}, replace() {} }) },
  "@/lib/auth": { getStoredUser: () => ({ id: 1, role: "admin" }) },
  "@/lib/alerts": { notifyError() {}, notifySuccess() {}, confirmAction: async () => true },
};
const reales = ["components/ninja-dev", "lib/hora-lima", "components/ordenes/etiquetas"];
const entorno = { id: 3, kind: "prod", url: "https://demo.example.com", hosting: null, visible_to_client: true, domain_expires_at: "2027-01-10", certificate_expires_at: null, secrets_location: null, expiring_soon: false };
const sistema = {
  id: 9, client_id: 5, name: "Portal Demo", description: "", status: "en_produccion", support_plan: "basico", stack: "", methodology: null, branch_flow: null,
  decision_url: null, repository_url: null, warranty_until: "2026-12-26", warranty_expiring: false, origin_project_id: null, environments: [entorno], can_manage: true,
};
const despliegue = {
  id: 4, system_id: 9, system_name: "Portal Demo", environment_id: 3, environment_kind: "prod", version: "v1.2", summary: "Nuevo menú",
  deployed_at: "2026-12-26T02:00:00", result: "ok", backup_done: true, smoke_test_passed: true, rollback_plan_written: false, rollback_plan: null, can_edit: true, published_update_id: null,
};
const api = {
  getDeployments: { deployments: [despliegue], can_register: true },
  getClientSystems: { systems: [sistema], can_manage: true },
  getClientSystem: sistema, getClients: [{ id: 5, company_name: "Ferretería Sol" }], getProjects: [],
};

test("el formulario del sistema nombra cada campo", async () => {
  const p = await montar("components/ninja-dev/form-sistema.tsx", {
    api, reales, fixtures, exportar: "FormSistema",
    props: { clients: [{ id: 5, company_name: "Ferretería Sol" }], projects: [], saving: false, onSubmit() {} },
  });
  for (const nombre of ["Cliente", "Nombre del sistema", "Qué hace, en una línea que entienda el cliente", "Stack de partida según el tipo de proyecto",
    "Stack elegido", "Metodología", "Flujo de ramas", "Por qué se eligió (enlace a la decisión; no lo ve el cliente)", "Repositorio (no lo ve el cliente)",
    "Estado", "Plan de soporte", "Garantía hasta", "Proyecto que lo construyó"]) {
    assert.ok(p.fields.has(nombre), `falta «${nombre}»`);
  }
});

test("el registro de despliegues nombra sus filtros y cada campo del alta", async () => {
  const p = await montar("components/ninja-dev/despliegues-board.tsx", { api, reales, fixtures, exportar: "DesplieguesBoard" });
  const html = await p.press("Registrar despliegue");
  for (const nombre of ["Sistema", "Resultado", "Entorno", "Versión", "Qué cambió, en palabras del cliente", "Cuándo, en hora de Lima (vacío = ahora)",
    "Cómo se revierte (sin claves: solo dónde están)"]) {
    assert.ok(p.fields.has(nombre), `falta «${nombre}»`);
  }
  // La fila muestra la hora de Lima.
  assert.match(html, /25 dic\.? 2026/);
});

test("al registrar, la hora elegida se envía como hora de Lima", async () => {
  const p = await montar("components/ninja-dev/despliegues-board.tsx", { api: { ...api, createDeployment: despliegue }, reales, fixtures, exportar: "DesplieguesBoard" });
  await p.press("Registrar despliegue");
  p.type("Sistema", "9");
  p.type("Entorno", "3");
  p.type("Versión", "v1.3");
  p.type("Qué cambió, en palabras del cliente", "Arreglo del pago");
  p.type("Resultado", "fallido");
  p.type("Cuándo, en hora de Lima (vacío = ahora)", "2026-12-25T22:00");
  await p.press("Guardar despliegue");
  const [, [enviado]] = p.llamadas.find(([n]) => n === "createDeployment");
  assert.equal(enviado.deployed_at, "2026-12-26T03:00:00");
});

test("la corrección de un despliegue nombra sus campos", async () => {
  const p = await montar("components/ninja-dev/detalle-despliegue.tsx", {
    api, reales, fixtures, exportar: "DetalleDespliegue",
    props: { despliegue, sistemas: [sistema], puedeQuitar: true, onCorregido() {}, onQuitar() {} },
  });
  assert.match(p.render(), /25 dic\.? 2026/);
  await p.press("Corregir");
  for (const nombre of ["Resultado", "Qué cambió"]) assert.ok(p.fields.has(nombre), `falta «${nombre}»`);
});

test("la ficha del sistema nombra cada campo del entorno y muestra la garantía sin cambiar de día", async () => {
  const p = await montar("components/ninja-dev/ficha-sistema.tsx", { api, reales, fixtures, exportar: "FichaSistema", props: { id: 9 } });
  const html = await p.press("Añadir entorno");
  assert.match(html, /26 dic\.? 2026/);
  for (const nombre of ["Tipo de entorno", "Dirección web", "Dónde está alojado", "Dominio vence", "Certificado vence", "Dónde están las claves (nunca las claves)"]) {
    assert.ok(p.fields.has(nombre), `falta «${nombre}»`);
  }
});

test("el listado de sistemas nombra sus filtros", async () => {
  const p = await montar("components/ninja-dev/sistemas-lista.tsx", { api, reales, fixtures, exportar: "SistemasLista" });
  for (const nombre of ["Cliente", "Estado"]) assert.ok(p.fields.has(nombre), `falta «${nombre}»`);
});
