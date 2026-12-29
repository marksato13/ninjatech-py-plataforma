// D-44: tras la conformidad, el cliente puede valorar la orden; Gestión ve el promedio.
import assert from "node:assert/strict";
import { test } from "node:test";
import { montar } from "./soporte/pantalla.mjs";

const reales = ["components/ordenes/valoracion", "components/ninja-dev/etiquetas"];
const orden = (extra = {}) => ({ id: 5, number: "OT-5", title: "Cambiar router", status: "accepted", client_id: 1, rating: null, items: [], events: [], ...extra });
const corte = () => new TypeError("Sin conexión");

async function valorar({ props = {}, fallan = {} } = {}) {
  const avisos = [];
  const valoradas = [];
  const p = await montar("components/ordenes/valoracion.tsx", {
    exportar: "ValorarOrden", reales, fallan,
    props: { orden: orden(), onValorada: (v) => valoradas.push(v), ...props },
    api: { rateWorkOrder: (id, cuerpo) => ({ score: cuerpo.score, comment: cuerpo.comment, created_at: "2026-12-27T15:00:00" }) },
    fixtures: { "@/lib/alerts": { notifyError: (t) => avisos.push(t) } },
  });
  return { ...p, avisos, valoradas };
}

test("tras la conformidad se ofrece valorar, y se envía la nota con el comentario limpio", async () => {
  const p = await valorar();
  p.render();
  p.type("4 de 5", "4");
  p.type("Comentario (opcional)", "  Muy ordenados  ");
  await p.enviar("Enviar valoración");
  assert.deepEqual(p.llamadas.find(([n]) => n === "rateWorkOrder"), ["rateWorkOrder", [5, { score: 4, comment: "Muy ordenados" }]]);
  assert.equal(p.valoradas[0].score, 4);
});

test("sin nota no se envía nada; el comentario solo es opcional", async () => {
  const p = await valorar();
  p.render();
  p.type("Comentario (opcional)", "Algo");
  await p.enviar("Enviar valoración");
  assert.equal(p.calls.includes("rateWorkOrder"), false);
});

test("si falla el envío, la nota y el comentario siguen elegidos", async () => {
  const p = await valorar({ fallan: { rateWorkOrder: corte() } });
  p.render();
  p.type("2 de 5", "2");
  p.type("Comentario (opcional)", "Llegaron tarde");
  const html = await p.enviar("Enviar valoración");
  assert.equal(p.avisos[0], "No se pudo guardar tu valoración");
  assert.match(html, /aria-label="2 de 5" name="nota" checked=""/);
  assert.match(html, /Llegaron tarde<\/textarea>/);
  assert.equal(p.valoradas.length, 0);
});

test("«Ahora no» la oculta sin enviar nada", async () => {
  const p = await valorar();
  p.render();
  const html = await p.press("Ahora no");
  assert.doesNotMatch(html, /Enviar valoración/);
  assert.equal(p.calls.includes("rateWorkOrder"), false);
});

test("antes de la conformidad no se ofrece, y ya valorada se muestra la nota", async () => {
  for (const status of ["assigned", "in_progress", "completed"]) {
    assert.equal((await valorar({ props: { orden: orden({ status }) } })).render(), "");
  }
  const html = (await valorar({ props: { orden: orden({ status: "closed", rating: { score: 4, comment: "Bien", created_at: "2026-12-27T15:00:00" } }) } })).render();
  assert.match(html, /Tu valoración/);
  assert.match(html, /4 de 5/);
  assert.match(html, /«Bien»/);
  assert.doesNotMatch(html, /Enviar valoración/);
});

const opinion = (resumen, fallan = {}) => montar("components/ordenes/valoracion.tsx", {
  exportar: "OpinionClientes", reales, fallan, api: { getWorkOrderRatingSummary: resumen },
});

test("Gestión: sin valoraciones no muestra un promedio", async () => {
  const html = (await opinion({ count: 0, average: null, recent: [] })).render();
  assert.match(html, /Aún no hay valoraciones de clientes/);
  assert.doesNotMatch(html, /de 5/);
});

test("Gestión: promedio, cantidad y comentarios", async () => {
  const html = (await opinion({ count: 2, average: 3.5, recent: [
    { work_order_id: 7, work_order_number: "OT-7", client_name: "Ferretería Sol", score: 5, comment: "Excelente", created_at: "2026-12-27T15:00:00" },
    { work_order_id: 8, work_order_number: "OT-8", client_name: "Panadería Luna", score: 2, comment: null, created_at: "2026-12-26T15:00:00" },
  ] })).render();
  assert.match(html, /3,5 de 5/);
  assert.match(html, /en 2 valoraciones/);
  assert.match(html, /OT-7 · Ferretería Sol/);
  assert.match(html, /«Excelente»/);
});

test("Gestión: si falla la carga se dice, no se muestra como sin valoraciones", async () => {
  const html = (await opinion({}, { getWorkOrderRatingSummary: corte() })).render();
  assert.match(html, /No se pudieron cargar las valoraciones/);
  assert.doesNotMatch(html, /Aún no hay valoraciones/);
});
