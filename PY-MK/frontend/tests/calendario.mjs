// D-42: el calendario de trabajo usa los días de Lima, también para lo que cruza medianoche.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const fuente = readFileSync(new URL("../src/components/calendario/datos.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(fuente, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const m = { exports: {} };
new Function("module", "exports", "require", outputText)(m, m.exports, () => ({}));
const { diaLima, horaLima, diasDe, semanasDelMes, semanaDe, filtrar, porDia, lista } = m.exports;

test("un trabajo de 22:00 a 02:00 en Lima aparece en los dos días", () => {
  // 22:00 del 27 en Lima = 03:00 UTC del 28; 02:00 del 28 en Lima = 07:00 UTC del 28.
  const e = { inicio: "2026-12-28T03:00:00", fin: "2026-12-28T07:00:00" };
  assert.equal(diaLima(e.inicio), "2026-12-27");
  assert.equal(horaLima(e.inicio), "22:00");
  assert.deepEqual(diasDe(e), ["2026-12-27", "2026-12-28"]);
});

test("un fin justo a medianoche no ocupa el día siguiente", () => {
  // 20:00 a 00:00 del 27 en Lima.
  assert.deepEqual(diasDe({ inicio: "2026-12-28T01:00:00", fin: "2026-12-28T05:00:00" }), ["2026-12-27"]);
});

test("las 23:30 UTC siguen siendo el mismo día en Lima, y las 04:59 UTC el anterior", () => {
  assert.equal(diaLima("2026-12-27T23:30:00"), "2026-12-27");
  assert.equal(diaLima("2026-12-28T04:59:00"), "2026-12-27");
  assert.equal(diaLima("2026-12-28T05:00:00Z"), "2026-12-28");
  assert.equal(diaLima("2026-12-28"), "2026-12-28");
});

test("un proyecto con fechas sin hora ocupa sus días tal cual", () => {
  assert.deepEqual(diasDe({ inicio: "2026-12-30", fin: "2027-01-02" }), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
});

test("la semana empieza en lunes y el mes se cubre entero", () => {
  assert.deepEqual(semanaDe("2026-12-27"), ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"]);
  const mes = semanasDelMes("2026-12-15");
  assert.equal(mes[0][0], "2026-11-30");
  assert.equal(mes.at(-1).at(-1), "2027-01-03");
  assert.ok(mes.flat().includes("2026-12-01") && mes.flat().includes("2026-12-31"));
  assert.equal(semanasDelMes("2027-02-10").flat().filter((d) => d.startsWith("2027-02")).length, 28);
});

test("filtra por persona y por línea", () => {
  const ev = [
    { key: "a", personas: [1], lineId: 3 },
    { key: "b", personas: [2], lineId: 3 },
    { key: "c", personas: [1, 2], lineId: null },
  ];
  assert.deepEqual(filtrar(ev, { persona: 1, linea: null }).map((e) => e.key), ["a", "c"]);
  assert.deepEqual(filtrar(ev, { persona: null, linea: 3 }).map((e) => e.key), ["a", "b"]);
  assert.deepEqual(filtrar(ev, { persona: 2, linea: 3 }).map((e) => e.key), ["b"]);
});

test("cada día ordena por hora de Lima y la lista solo trae días con algo", () => {
  const ev = [
    { key: "noche", titulo: "Noche", inicio: "2026-12-28T03:00:00", fin: "2026-12-28T07:00:00" },
    { key: "manana", titulo: "Mañana", inicio: "2026-12-27T14:00:00" },
    { key: "proy", titulo: "Proyecto", inicio: "2026-12-27" },
  ];
  const dias = porDia(ev, ["2026-12-27", "2026-12-28"]);
  assert.deepEqual(dias.get("2026-12-27").map((e) => e.key), ["proy", "manana", "noche"]);
  assert.deepEqual(dias.get("2026-12-28").map((e) => e.key), ["noche"]);
  assert.deepEqual(lista(ev, "2026-12-26", 5).map((d) => d.dia), ["2026-12-27", "2026-12-28"]);
});

// La pantalla, con sus fuentes de datos simuladas.
import { montar } from "./soporte/pantalla.mjs";

const limaHoy = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const masDias = (dia, n) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
// Mañana de 22:00 a 02:00 en Lima: de 03:00 a 07:00 UTC del día siguiente.
const manana = masDias(limaHoy(), 1);
const pasado = masDias(limaHoy(), 2);
const ventana = { id: 5, project_id: 9, title: "Cambio de firewall", starts_at: `${pasado}T03:00:00`, ends_at: `${pasado}T07:00:00`, status: "approved", requested_by_user_id: 20 };
const ordenes = [
  { id: 31, number: "OT-31", title: "Visita propia", status: "assigned", assigned_to: 11, assignee_name: "Yo", scheduled_for: `${manana}T15:00:00`, line_id: 1 },
  { id: 32, number: "OT-32", title: "Visita de Ana", status: "assigned", assigned_to: 20, assignee_name: "Ana Torres", scheduled_for: `${manana}T16:00:00`, line_id: 2 },
];

const calendario = (props = {}, fallan = {}) => montar("components/calendario/calendario.tsx", {
  exportar: "Calendario", reales: ["components/calendario/", "components/ordenes/etiquetas"], fallan,
  props: { viewer: 11, ordenes: "equipo", revisiones: true, proyectos: true, ...props },
  api: {
    getWorkWindows: [ventana], getWorkOrders: ordenes, getSecurityReviews: [], getMisLineas: [{ id: 1, name: "Sec" }, { id: 2, name: "Dev" }],
    getProjects: [{ id: 9, name: "Red central", line_id: 1, start_date: null, end_date: `${manana}` }],
  },
});

test("pantalla: en la lista, el trabajo de 22:00 a 02:00 sale en sus dos días de Lima", async () => {
  const p = await calendario();
  p.render();
  const html = await p.press("Lista");
  const partes = html.split("<h4");
  const conVentana = partes.filter((x) => x.includes("Cambio de firewall"));
  assert.equal(conVentana.length, 2, html);
  assert.match(conVentana[0], /22:00/);
  assert.match(conVentana[1], /sigue/);
  assert.match(html, /href="\/dashboard\/work-orders\/31"/);
  assert.match(html, /Cierre previsto: Red central/);
});

test("pantalla: «Solo lo mío» y la línea dejan fuera lo de otras personas y líneas", async () => {
  const p = await calendario();
  p.render();
  await p.press("Lista");
  let html = p.type("Persona", "11");
  assert.match(html, /OT-31/);
  assert.doesNotMatch(html, /OT-32|Cambio de firewall/);
  p.type("Persona", "");
  html = p.type("Línea", "2");
  assert.match(html, /OT-32/);
  assert.doesNotMatch(html, /OT-31|Cambio de firewall/);
  assert.match(p.render(), /<option value="20">Ana Torres<\/option>/);
});

test("pantalla: si falla una fuente se avisa y el resto se ve", async () => {
  const p = await calendario({}, { getWorkOrders: new TypeError("Sin conexión") });
  p.render();
  const html = await p.press("Lista");
  assert.match(html, /No se pudieron cargar las órdenes. El calendario muestra el resto./);
  assert.match(html, /Cambio de firewall/);
});

test("pantalla: una fuente que la persona no puede ver no se consulta", async () => {
  const p = await calendario({ ordenes: null, revisiones: false, proyectos: false });
  assert.deepEqual([...new Set(p.calls)].sort(), ["getMisLineas", "getWorkWindows"]);
  assert.doesNotMatch(p.render(), /OT-31/);
});

test("pantalla: la vista de mes empieza en lunes y marca hoy", async () => {
  const html = (await calendario()).render();
  assert.match(html, /role="columnheader">Lun</);
  assert.equal((html.match(/role="columnheader"/g) ?? []).length, 7);
  assert.match(html, /class="celda [^"]*hoy/);
});
