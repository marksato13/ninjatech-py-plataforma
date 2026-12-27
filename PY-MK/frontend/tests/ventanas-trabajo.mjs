// D-17: Ventanas de trabajo. La hora elegida y la mostrada son siempre de Lima, aunque el
// equipo use otra zona. Se ejecuta con TZ=America/Lima, UTC y Europe/Madrid.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import { montar } from "./soporte/pantalla.mjs";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const zona = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

function cargar(file, modules = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => modules[name] ?? require(name), exports);
  return exports;
}
const datos = cargar("components/work-windows/datos.ts", { "@/lib/hora-lima": cargar("lib/hora-lima.ts") });

test(`elegir las 22:00 envía las 03:00 UTC del día siguiente (equipo en ${zona})`, () => {
  assert.equal(datos.limaAIso("2026-12-29T22:00"), "2026-12-30T03:00:00Z");
  assert.equal(datos.limaAIso(""), null);
});

test(`ida y vuelta: lo enviado se muestra a la misma hora de Lima (equipo en ${zona})`, () => {
  assert.match(datos.fecha("2026-12-30T03:00:00"), /29 dic\.? 2026.*10:00\s?p\.?\s?m\./);
  assert.match(datos.fecha(datos.limaAIso("2026-12-29T22:00")), /29 dic\.? 2026.*10:00\s?p\.?\s?m\./);
  assert.equal(datos.fecha(null), "—");
});

test(`la anticipación de 72 horas se cuenta en hora de Lima (equipo en ${zona})`, () => {
  // Ahora: 26 dic a las 22:00 de Lima.
  const ahora = Date.parse("2026-12-27T03:00:00Z");
  assert.equal(datos.horasHasta("2026-12-29T22:00", ahora), 72);
  const form = { ...datos.FORM_VACIO, project_id: "1", title: "Cambio de firewall", change_description: "Paso 1", rollback_plan: "Restaurar copia" };
  assert.equal(datos.problemaVentana({ ...form, starts_at: "2026-12-29T22:00", ends_at: "2026-12-29T23:30" }, ahora), null);
  assert.deepEqual(datos.problemaVentana({ ...form, starts_at: "2026-12-29T21:59", ends_at: "2026-12-29T23:30" }, ahora)?.[0], "Muy pronto");
  assert.equal(datos.problemaVentana({ ...form, is_emergency: true, starts_at: "2026-12-27T01:00", ends_at: "2026-12-27T02:00" }, ahora), null);
  assert.deepEqual(datos.problemaVentana({ ...form, starts_at: "2027-01-05T22:00", ends_at: "2027-01-05T21:00" }, ahora)?.[0], "Fechas inválidas");
  assert.deepEqual(datos.problemaVentana({ ...form, title: "" }, ahora)?.[0], "Faltan datos");
});

// ── Pantalla ──
const ventana = { id: 5, project_id: 1, title: "Cambio de firewall", change_description: "Paso 1", systems_affected: "FortiGate", impact: "high", rollback_plan: "Restaurar copia",
  is_emergency: false, status: "requested", starts_at: "2026-12-30T03:00:00", ends_at: "2026-12-30T04:30:00", client_decision_at: null, client_comment: null, execution_note: null };
function preparar(mode = "staff") {
  return montar("components/work-windows/work-windows-board.tsx", {
    api: { getWorkWindows: [ventana], getProjects: [{ id: 1, name: "Red de la sede" }], requestWorkWindow: ventana },
    reales: ["components/work-windows", "lib/hora-lima"],
    fixtures: { "@/lib/auth": { getStoredUser: () => ({ id: 1, role: "admin" }) }, "@/lib/alerts": { notifyError() {}, notifySuccess() {}, confirmAction: async () => true } },
    exportar: "WorkWindowsBoard", props: { mode },
  });
}

test(`la lista muestra las horas de Lima y lo dice (equipo en ${zona})`, async () => {
  const p = await preparar();
  const html = p.render();
  assert.match(html, /Cuándo \(hora de Lima\)/);
  assert.match(html, /29 dic\.? 2026.*10:00\s?p\.?\s?m\..*→.*29 dic\.? 2026.*11:30\s?p\.?\s?m\./);
});

test(`al pedir, la hora elegida viaja como hora de Lima y el campo lo indica (equipo en ${zona})`, async () => {
  const p = await preparar();
  await p.press("Pedir ventana");
  for (const nombre of ["Proyecto", "Título del cambio", "Qué se va a hacer, paso a paso", "Sistemas afectados", "Impacto",
    "Plan de vuelta atrás: cómo se deja todo como estaba si algo falla", "Inicio, en hora de Lima", "Fin (hora límite), en hora de Lima"]) {
    assert.ok(p.fields.has(nombre), `falta «${nombre}»`);
  }
  p.type("Proyecto", "1");
  p.type("Título del cambio", "Cambio de firewall");
  p.type("Qué se va a hacer, paso a paso", "Paso 1");
  p.type("Plan de vuelta atrás: cómo se deja todo como estaba si algo falla", "Restaurar copia");
  p.type("Inicio, en hora de Lima", "2030-01-10T22:00");
  p.type("Fin (hora límite), en hora de Lima", "2030-01-10T23:30");
  await p.press("Enviar petición");
  const [, [enviado]] = p.llamadas.find(([n]) => n === "requestWorkWindow");
  assert.equal(enviado.starts_at, "2030-01-11T03:00:00Z");
  assert.equal(enviado.ends_at, "2030-01-11T04:30:00Z");
});

test("los filtros tienen etiqueta visible", async () => {
  const p = await preparar();
  for (const nombre of ["Proyecto", "Estado"]) assert.ok(p.fields.has(nombre), `falta «${nombre}»`);
});
