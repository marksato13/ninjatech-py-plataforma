// D-23: Auditoría, ficha de cliente y consolas muestran los instantes en hora de Lima y
// los días tal cual, sea cual sea la zona del equipo. Se ejecuta una vez por zona:
//   for z in America/Lima UTC Europe/Madrid; do TZ=$z node --test tests/fechas-auditoria-soporte.mjs; done
// Todos los datos son inventados.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import { montar } from "./soporte/pantalla.mjs";

const require = createRequire(import.meta.url);
const ts = require("typescript");

function load(file) {
  const { outputText } = ts.transpileModule(readFileSync(new URL("../src/" + file, import.meta.url), "utf8"), {
    fileName: file, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, () => ({}));
  return exports;
}

const { fechaCorta, diasHasta, hoyEnLima } = load("lib/consolas.ts");
const { horaAuditoria } = load("components/auditoria/hora.ts");
// Viernes 25/12/2026 a las 21:00 en Lima.
const AHORA = new Date("2026-12-26T02:00:00Z");

test("un instante se ve en hora de Lima, con segundos en Auditoría", () => {
  assert.equal(horaAuditoria("2026-12-26T02:00:05"), "25/12/2026 21:00:05");
  assert.equal(horaAuditoria("2026-12-26T05:00:00"), "26/12/2026 00:00:00");
  assert.equal(horaAuditoria("2026-12-26T02:00:05Z"), "25/12/2026 21:00:05");
  assert.equal(horaAuditoria("2026-12-26T02:00:05.123456"), "25/12/2026 21:00:05");
  assert.equal(horaAuditoria(null), "—");
  assert.equal(horaAuditoria(""), "—");
});

test("un día sin hora es ese día en todas partes", () => {
  assert.equal(fechaCorta("2026-12-26"), "26/12/2026");
  assert.equal(fechaCorta("2026-01-01"), "01/01/2026");
  assert.equal(fechaCorta(null), "—");
  assert.equal(fechaCorta(""), "—");
  assert.equal(fechaCorta("no es fecha"), "no es fecha");
});

test("la fecha escrita en una revisión conserva su día; un instante con zona pasa a Lima", () => {
  assert.equal(fechaCorta("2026-12-24T22:00"), "24/12/2026");
  assert.equal(fechaCorta("2026-12-24T22:00:00"), "24/12/2026");
  assert.equal(fechaCorta("2026-12-26T02:00:00Z"), "25/12/2026");
  assert.equal(fechaCorta("2026-12-26T05:00:00Z"), "26/12/2026");
});

test("los días que faltan se cuentan desde hoy en Lima", () => {
  assert.equal(hoyEnLima(AHORA), "2026-12-25");
  assert.equal(diasHasta("2026-12-25", AHORA), 0);
  assert.equal(diasHasta("2026-12-26", AHORA), 1);
  assert.equal(diasHasta("2026-12-20", AHORA), -5);
  assert.equal(diasHasta("2027-01-24", AHORA), 30);
});

test("las revisiones de la ficha de cliente muestran el día que se escribió", async () => {
  const p = await montar("app/(admin)/dashboard/clients/[id]/soporte.tsx", {
    api: {},
    reales: ["app/(admin)/dashboard/clients/[id]/soporte", "app/(admin)/dashboard/clients/[id]/cifras", "lib/consolas", "lib/labels", "lib/role-utils"],
    fixtures: { "../../work-requests/queue": { quoteStatus: () => "" } },
    exportar: "RevisionesCliente",
    props: { clientId: 3, failed: false, items: [{ id: 7, status: "closed", scheduled_at: "2026-12-24T22:00:00", executed_at: "2026-12-31T23:30:00", findings_count: 0 }] },
  });
  const html = p.render();
  assert.match(html, /24\/12\/2026/);
  assert.match(html, /31\/12\/2026/);
  assert.doesNotMatch(html, /25\/12\/2026|01\/01\/2027/);
});

function auditoria(busqueda) {
  return montar("app/(admin)/dashboard/audit/page.tsx", {
    api: {
      getAuditLogs: [{ id: 1, action: "client.updated", entity_type: "client", entity_id: "5", user_id: 2, created_at: "2026-12-26T02:00:05" }],
      getUsers: [{ id: 2, full_name: "Ana Inventada" }],
      exportAuditLogs: null,
    },
    reales: ["components/auditoria", "lib/audit-labels"],
    fixtures: { "next/navigation": { useSearchParams: () => new URLSearchParams(busqueda) }, "@/lib/alerts": { notifyError() {} } },
  });
}

test("Auditoría muestra el evento en hora de Lima con segundos", async () => {
  const html = (await auditoria("")).render();
  assert.match(html, /<time dateTime="2026-12-26T02:00:05.000Z">25\/12\/2026 21:00:05<\/time>/);
  assert.match(html, /Fecha y hora \(Lima\)/);
  assert.match(html, /hora de Lima/);
});

test("los filtros de Auditoría piden al servidor los mismos días que antes", async () => {
  const p = await auditoria("date_from=2026-12-25&date_to=2026-12-25&action=client.updated");
  const pedidas = p.llamadas.filter(([nombre]) => nombre === "getAuditLogs").map(([, args]) => args[1]);
  assert.ok(pedidas.length > 0);
  for (const filtros of pedidas) {
    assert.equal(filtros.date_from, "2026-12-25");
    assert.equal(filtros.date_to, "2026-12-25");
  }
  assert.match(p.render(), /25\/12\/2026 21:00:05/);
});
