// D-15: Requisitos del proyecto. Fija qué ve y puede hacer el equipo y qué ve el cliente
// antes de separar la pantalla en piezas, y comprueba los avisos con «Reintentar».
import assert from "node:assert/strict";
import { test } from "node:test";
import { montar } from "./soporte/pantalla.mjs";

const corte = () => new TypeError("Failed to fetch");
const item = (id, extra = {}) => ({ id, code: `R-0${id}`, kind: "funcional", title: `Requisito ${id}`, detail: null, priority: "imprescindible", position: id, ...extra });
const borrador = { id: 95, number: 2, status: "borrador", summary: null, client_note: null, sent_at: null, decided_at: null, items: [item(1, { source_note: "Reunión del lunes" }), item(2)] };
const aprobada = { id: 80, number: 1, status: "aprobado", summary: "Base", client_note: null, sent_at: null, decided_at: "2026-12-20T15:00:00", items: [item(3)] };
const enviada = { ...borrador, status: "enviado", sent_at: "2026-12-26T02:00:00" };
const vista = (extra) => ({ project_id: 317, can_write: true, can_send: true, can_decide: false, approved_number: 1, approval: null, versions: [borrador, aprobada], ...extra });

function preparar({ datos, modo = "equipo", fallan = {} }) {
  return montar("components/requisitos/requisitos.tsx", {
    api: {
      getRequisitos: datos, getProjectEvidence: { items: [] },
      getRequirementApproval: { phase: null, representative_id: null, phases: [], candidates: [] },
    },
    reales: ["components/requisitos", "components/portal/etiquetas", "components/proyectos/evidencias"],
    fixtures: { "@/lib/alerts": {} },
    exportar: "Requisitos",
    props: { projectId: 317, modo },
    fallan,
  });
}

test("el equipo con un borrador ve todas sus acciones", async () => {
  const p = await preparar({ datos: vista() });
  const html = p.render();
  for (const accion of ["Añadir requisito", "Editar R-01", "Quitar R-01", "Editar R-02", "Quitar R-02", "Enviar al cliente", "Añadir resumen", "Descartar borrador"]) {
    assert.ok(p.buttons.has(accion), `falta «${accion}»`);
  }
  assert.match(html, /Nota interna: Reunión del lunes/);
  assert.match(html, /Versión 2.*Borrador/s);
  assert.match(html, /Sigue vigente la versión 1, aprobada/);
  assert.match(html, /Versiones anteriores.*Versión 1/s);
  assert.ok(!p.buttons.has("Aprobar requisitos"));
});

test("el equipo sin permiso de envío no envía ni descarta", async () => {
  const p = await preparar({ datos: vista({ can_send: false }) });
  assert.ok(!p.buttons.has("Enviar al cliente"));
  assert.ok(!p.buttons.has("Descartar borrador"));
  assert.match(p.render(), /un administrador lo envía al cliente/);
});

test("el equipo con la versión aprobada prepara otra", async () => {
  const p = await preparar({ datos: vista({ versions: [aprobada] }) });
  assert.ok(p.buttons.has("Preparar otra versión"));
  assert.ok(!p.buttons.has("Añadir requisito"));
});

test("el cliente ve la versión enviada sin notas internas ni acciones del equipo", async () => {
  const conNota = { ...enviada, items: [item(1, { source_note: "Solo equipo" })] };
  const p = await preparar({ datos: vista({ can_write: false, can_send: false, can_decide: true, versions: [conNota, aprobada] }), modo: "cliente" });
  const html = p.render();
  assert.match(html, /Lo que vamos a construir/);
  assert.doesNotMatch(html, /Nota interna|Solo equipo/);
  for (const accion of ["Añadir requisito", "Editar R-01", "Enviar al cliente", "Descartar borrador", "Guardar configuración"]) {
    assert.ok(!p.buttons.has(accion), `sobra «${accion}»`);
  }
  assert.ok(p.buttons.has("Aprobar requisitos"));
  assert.ok(p.buttons.has("Pedir cambios"));
});

test("si falla la carga, se puede reintentar", async () => {
  const p = await preparar({ datos: vista(), fallan: { getRequisitos: corte() } });
  let html = await p.refresh();
  assert.match(html, /No se pudieron cargar los requisitos/);
  p.failures.delete("getRequisitos");
  await p.press("Reintentar");
  html = await p.refresh();
  assert.match(html, /Requisitos del proyecto/);
});

test("si falla una actualización, se conserva lo cargado con un aviso y «Reintentar»", async () => {
  const p = await preparar({ datos: vista() });
  p.failures.set("getRequisitos", corte());
  const html = await p.refresh();
  assert.match(html, /Requisito 1/);
  assert.match(html, /No se pudieron actualizar los requisitos/);
  assert.ok(p.buttons.has("Reintentar"));
});

test("si fallan las evidencias, se dice y se pueden reintentar sin perder los requisitos", async () => {
  const p = await preparar({ datos: vista(), fallan: { getProjectEvidence: corte() } });
  const html = await p.refresh();
  assert.match(html, /Requisito 1/);
  assert.match(html, /No se pudieron cargar las evidencias/);
  p.failures.delete("getProjectEvidence");
  await p.press("Reintentar evidencias");
  assert.doesNotMatch(await p.refresh(), /No se pudieron cargar las evidencias/);
});

test("ningún archivo de Requisitos pasa de 250 líneas", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const carpeta = new URL("../src/components/requisitos/", import.meta.url);
  for (const archivo of readdirSync(carpeta)) {
    const lineas = readFileSync(new URL(archivo, carpeta), "utf8").split("\n").length - 1;
    assert.ok(lineas <= 250, `${archivo} tiene ${lineas} líneas`);
  }
});
