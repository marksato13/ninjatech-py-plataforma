// D-18: solicitudes de cambio. Fija lo que ya hacían la vista del equipo (estimar y convertir)
// y la del cliente (aprobar y rechazar) para poder separarlas en piezas sin cambiar sus reglas.
import assert from "node:assert/strict";
import { test } from "node:test";
import { montar, ApiError } from "./soporte/pantalla.mjs";

const ARCHIVO = "components/tickets/solicitud-cambio.tsx";
const corte = () => new TypeError("Failed to fetch");

const cambio = (extra = {}) => ({
  id: 41, title: "Reporte mensual en PDF", client_id: 5, kind: "cambio", status: "open",
  estimate_hours: null, estimate_note: null, estimated_at: null,
  client_decision: null, client_decision_note: null, client_decision_at: null,
  converted_project_id: null, warranty_until: null, ...extra,
});
const estimado = (extra = {}) => cambio({ estimate_hours: 12, estimate_note: "Incluye el diseño", estimated_at: "2026-12-26T02:00:00", ...extra });
const aprobado = (extra = {}) => estimado({ client_decision: "approved", client_decision_at: "2026-12-26T15:00:00", ...extra });

const PROYECTOS = [
  { id: 3, name: "Portal web", client_id: 5 },
  { id: 4, name: "Proyecto de otro cliente", client_id: 9 },
];
const USUARIOS = [
  { id: 1, full_name: "Ana Torres", is_active: true, role_code: "admin" },
  { id: 2, full_name: "Bruno Cliente", is_active: true, role_code: "client" },
  { id: 3, full_name: "Carla Baja", is_active: false, role_code: "collaborator" },
];

async function preparar(exportar, { ticket, esAdmin = true, fallan = {}, api = {}, alertas = {} }) {
  const avisos = [];
  const actualizados = [];
  const pedidos = [];
  const fixtures = {
    "@/lib/alerts": {
      notifyError: (t, d) => avisos.push(["error", t, d]),
      notifySuccess: (t) => avisos.push(["ok", t]),
      confirmApprove: async (opciones) => { pedidos.push(["confirmar", opciones]); return alertas.confirmar ?? true; },
      askReason: async (opciones) => { pedidos.push(["motivo", opciones]); return alertas.motivo === undefined ? "Esperaba menos horas" : alertas.motivo; },
    },
  };
  const p = await montar(ARCHIVO, {
    api: {
      estimateChange: (id, cuerpo) => ({ ...ticket, estimate_hours: cuerpo.hours, estimate_note: cuerpo.note, estimated_at: "2026-12-27T02:00:00", client_decision: null }),
      convertChange: () => ({ ...ticket, converted_project_id: 3 }),
      decideChange: (id, decision, nota) => ({ ...ticket, client_decision: decision, client_decision_note: nota }),
      getProjects: PROYECTOS,
      getUsers: USUARIOS,
      ...api,
    },
    reales: ["components/tickets", "components/portal/etiquetas"],
    fixtures,
    fallan,
    exportar,
    props: exportar === "CambioEquipo" ? { ticket, esAdmin, onActualizado: (t) => actualizados.push(t) } : { ticket, onActualizado: (t) => actualizados.push(t) },
    mutaciones: true,
  });
  return { ...p, avisos, actualizados, pedidos };
}

const enviados = (p, nombre) => p.llamadas.filter(([n]) => n === nombre).map(([, args]) => args);

// ─── Equipo: estimar ─────────────────────────────────────────────────────

test("el equipo estima: envía horas y nota, avisa y devuelve el ticket", async () => {
  const p = await preparar("CambioEquipo", { ticket: cambio() });
  p.type("Horas estimadas", "12.5");
  p.type("Qué incluye la estimación", "  Incluye el diseño  ");
  await p.press("Enviar estimación");
  await p.esperar();
  assert.deepEqual(enviados(p, "estimateChange"), [[41, { hours: 12.5, note: "Incluye el diseño" }]]);
  assert.deepEqual(p.avisos.at(-1), ["ok", "Estimación enviada al cliente"]);
  assert.equal(p.actualizados.at(-1).estimate_hours, 12.5);
});

test("una nota vacía se envía como null", async () => {
  const p = await preparar("CambioEquipo", { ticket: cambio() });
  p.type("Horas estimadas", "8");
  await p.press("Enviar estimación");
  await p.esperar();
  assert.deepEqual(enviados(p, "estimateChange"), [[41, { hours: 8, note: null }]]);
});

test("horas fuera de rango no se envían", async () => {
  for (const horas of ["", "0", "-3", "10000"]) {
    const p = await preparar("CambioEquipo", { ticket: cambio() });
    p.type("Horas estimadas", horas);
    await p.press("Enviar estimación");
    await p.esperar();
    assert.equal(enviados(p, "estimateChange").length, 0, `«${horas}» no debería enviarse`);
  }
});

test("tras un rechazo, reestimar avisa que el cliente vuelve a decidir", async () => {
  const p = await preparar("CambioEquipo", {
    ticket: estimado({ client_decision: "rejected", client_decision_note: "Muy caro", client_decision_at: "2026-12-26T15:00:00" }),
  });
  const html = p.render();
  assert.match(html, /Rechazado por el cliente/);
  assert.match(html, /«Muy caro»/);
  assert.match(html, /Al reestimar, el cliente vuelve a decidir/);
  assert.match(html, /value="12"/);
  p.type("Reestimar (horas)", "9");
  await p.press("Enviar nueva estimación");
  await p.esperar();
  assert.deepEqual(p.avisos.at(-1), ["ok", "Estimación nueva enviada al cliente"]);
});

test("si falla la estimación, se conservan las horas y la nota y se da el motivo", async () => {
  const p = await preparar("CambioEquipo", {
    ticket: cambio(),
    fallan: { estimateChange: new ApiError("El cambio ya fue convertido", 409) },
  });
  p.type("Horas estimadas", "12");
  p.type("Qué incluye la estimación", "Incluye el diseño");
  await p.press("Enviar estimación");
  const html = await p.esperar();
  assert.deepEqual(p.avisos.at(-1), ["error", "No se pudo estimar", "El cambio ya fue convertido"]);
  assert.equal(p.actualizados.length, 0);
  assert.match(html, /value="12"/);
  assert.match(html, /Incluye el diseño/);
});

test("aprobado o convertido ya no se puede estimar", async () => {
  for (const ticket of [aprobado(), aprobado({ converted_project_id: 3 })]) {
    const p = await preparar("CambioEquipo", { ticket, esAdmin: false });
    assert.ok(!p.buttons.has("Enviar estimación"));
    assert.ok(!p.buttons.has("Enviar nueva estimación"));
  }
});

// ─── Equipo: convertir ───────────────────────────────────────────────────

test("sin ser admin, un cambio aprobado solo avisa y no pide proyectos", async () => {
  const p = await preparar("CambioEquipo", { ticket: aprobado(), esAdmin: false });
  assert.match(p.render(), /Un administrador lo convertirá en tarea/);
  assert.ok(!p.buttons.has("Convertir en tarea"));
  assert.equal(enviados(p, "getProjects").length, 0);
  assert.equal(enviados(p, "getUsers").length, 0);
});

test("convertir en un proyecto existente ofrece solo los del cliente y el equipo activo", async () => {
  const p = await preparar("CambioEquipo", { ticket: aprobado() });
  const html = p.render();
  assert.match(html, /Portal web/);
  assert.doesNotMatch(html, /Proyecto de otro cliente/);
  assert.match(html, /Ana Torres/);
  assert.doesNotMatch(html, /Bruno Cliente/);
  assert.doesNotMatch(html, /Carla Baja/);
  p.type("Proyecto", "3");
  p.type("Responsable de la tarea", "1");
  await p.press("Convertir en tarea");
  await p.esperar();
  assert.deepEqual(enviados(p, "convertChange"), [[41, { assigned_user_id: 1, project_id: 3, project_name: null }]]);
  assert.deepEqual(p.avisos.at(-1), ["ok", "Cambio convertido en tarea"]);
  assert.equal(p.actualizados.at(-1).converted_project_id, 3);
});

test("convertir en un proyecto nuevo envía su nombre", async () => {
  const p = await preparar("CambioEquipo", { ticket: aprobado() });
  p.type("Proyecto nuevo", "on");
  p.type("Nombre del proyecto nuevo", "  Reportes  ");
  p.type("Responsable de la tarea", "1");
  await p.press("Convertir en tarea");
  await p.esperar();
  assert.deepEqual(enviados(p, "convertChange"), [[41, { assigned_user_id: 1, project_id: null, project_name: "Reportes" }]]);
});

test("sin proyecto o sin responsable no se convierte", async () => {
  const p = await preparar("CambioEquipo", { ticket: aprobado() });
  p.type("Responsable de la tarea", "1");
  await p.press("Convertir en tarea");
  p.type("Proyecto nuevo", "on");
  p.type("Nombre del proyecto nuevo", "ab");
  await p.press("Convertir en tarea");
  await p.esperar();
  assert.equal(enviados(p, "convertChange").length, 0);
});

test("si falla convertir, se conservan el proyecto y el responsable", async () => {
  const p = await preparar("CambioEquipo", { ticket: aprobado(), fallan: { convertChange: corte() } });
  p.type("Proyecto", "3");
  p.type("Responsable de la tarea", "1");
  await p.press("Convertir en tarea");
  const html = await p.esperar();
  assert.equal(p.avisos.at(-1)[1], "No se pudo convertir");
  assert.equal(p.actualizados.length, 0);
  assert.match(html, /<option value="3" selected="">Portal web<\/option>/);
  assert.match(html, /<option value="1" selected="">Ana Torres<\/option>/);
});

test("convertido: enlaza al proyecto del equipo", async () => {
  const p = await preparar("CambioEquipo", { ticket: aprobado({ converted_project_id: 3 }) });
  const html = p.render();
  assert.match(html, /Convertido en tarea/);
  assert.match(html, /href="\/dashboard\/projects\/3"/);
  assert.ok(!p.buttons.has("Convertir en tarea"));
});

// ─── Cliente: aprobar y rechazar ─────────────────────────────────────────

test("sin estimación, el cliente ve que el equipo está estimando y no puede decidir", async () => {
  const p = await preparar("CambioCliente", { ticket: cambio() });
  assert.match(p.render(), /El equipo está estimando cuánto trabajo lleva/);
  assert.ok(!p.buttons.has("Aprobar"));
  assert.ok(!p.buttons.has("Rechazar"));
});

test("aprobar pide confirmación con las horas y envía la decisión", async () => {
  const p = await preparar("CambioCliente", { ticket: estimado() });
  assert.match(p.render(), /12 h/);
  await p.press("Aprobar");
  await p.esperar();
  assert.match(p.pedidos[0][1].text, /12 h para «Reporte mensual en PDF»/);
  assert.deepEqual(enviados(p, "decideChange"), [[41, "approved", null]]);
  assert.deepEqual(p.avisos.at(-1), ["ok", "Estimación aprobada"]);
  assert.equal(p.actualizados.at(-1).client_decision, "approved");
});

test("aprobar cancelado no envía nada", async () => {
  const p = await preparar("CambioCliente", { ticket: estimado(), alertas: { confirmar: false } });
  await p.press("Aprobar");
  await p.esperar();
  assert.equal(enviados(p, "decideChange").length, 0);
});

test("rechazar envía el motivo escrito", async () => {
  const p = await preparar("CambioCliente", { ticket: estimado() });
  await p.press("Rechazar");
  await p.esperar();
  assert.deepEqual(enviados(p, "decideChange"), [[41, "rejected", "Esperaba menos horas"]]);
  assert.deepEqual(p.avisos.at(-1), ["ok", "Rechazo enviado al equipo"]);
});

test("rechazar cancelado no envía nada", async () => {
  const p = await preparar("CambioCliente", { ticket: estimado(), alertas: { motivo: null } });
  await p.press("Rechazar");
  await p.esperar();
  assert.equal(enviados(p, "decideChange").length, 0);
});

test("si falla la decisión, se avisa y los botones siguen", async () => {
  const p = await preparar("CambioCliente", { ticket: estimado(), fallan: { decideChange: corte() } });
  await p.press("Aprobar");
  await p.esperar();
  assert.equal(p.avisos.at(-1)[1], "No se pudo registrar tu decisión");
  assert.equal(p.actualizados.length, 0);
  assert.ok(p.buttons.has("Aprobar"));
  assert.ok(p.buttons.has("Rechazar"));
});

test("aprobado y convertido: el cliente ve su proyecto", async () => {
  const p = await preparar("CambioCliente", { ticket: aprobado({ converted_project_id: 3 }) });
  const html = p.render();
  assert.match(html, /Aprobó/);
  assert.match(html, /href="\/portal\/projects\/3"/);
  assert.ok(!p.buttons.has("Aprobar"));
});

// ─── Lo que añade D-18 ───────────────────────────────────────────────────

test("cada campo del equipo tiene una etiqueta visible", async () => {
  const estimar = await preparar("CambioEquipo", { ticket: cambio() });
  for (const nombre of ["Horas estimadas", "Qué incluye la estimación"]) assert.ok(estimar.fields.has(nombre), nombre);
  const convertir = await preparar("CambioEquipo", { ticket: aprobado() });
  for (const nombre of ["Proyecto existente", "Proyecto nuevo", "Proyecto", "Responsable de la tarea"]) assert.ok(convertir.fields.has(nombre), nombre);
  convertir.type("Proyecto nuevo", "on");
  assert.ok(convertir.fields.has("Nombre del proyecto nuevo"));
  // Ningún campo depende solo de `aria-label` o del texto de ejemplo.
  assert.doesNotMatch(estimar.render() + convertir.render(), /aria-label=/);
});

test("unas horas fuera de rango se explican junto al campo", async () => {
  const p = await preparar("CambioEquipo", { ticket: cambio() });
  assert.doesNotMatch(p.render(), /Escribe un número de horas/);
  const html = p.type("Horas estimadas", "0");
  assert.match(html, /aria-invalid="true"[^>]*aria-describedby="estimacion-41-horas"/);
  assert.match(html, /id="estimacion-41-horas">Escribe un número de horas mayor que 0 y de hasta 9999/);
});

test("un nombre de proyecto demasiado corto se explica junto al campo", async () => {
  const p = await preparar("CambioEquipo", { ticket: aprobado() });
  p.type("Proyecto nuevo", "on");
  const html = p.type("Nombre del proyecto nuevo", "ab");
  assert.match(html, /El nombre necesita al menos 3 caracteres/);
  assert.match(html, /maxLength="160"|maxlength="160"/);
});

test("la estimación no se envía dos veces mientras se está enviando", async () => {
  let liberar;
  const p = await preparar("CambioEquipo", {
    ticket: cambio(),
    api: { estimateChange: () => new Promise((r) => { liberar = r; }) },
  });
  p.type("Horas estimadas", "12");
  await p.enviar("Enviar estimación");
  await p.enviar("Enviando…");
  assert.equal(enviados(p, "estimateChange").length, 1);
  liberar(estimado());
  await p.esperar();
});

test("la conversión no se envía dos veces mientras se está enviando", async () => {
  let liberar;
  const p = await preparar("CambioEquipo", {
    ticket: aprobado(),
    api: { convertChange: () => new Promise((r) => { liberar = r; }) },
  });
  p.type("Proyecto", "3");
  p.type("Responsable de la tarea", "1");
  await p.enviar("Convertir en tarea");
  await p.enviar("Convirtiendo…");
  assert.equal(enviados(p, "convertChange").length, 1);
  liberar(aprobado({ converted_project_id: 3 }));
  await p.esperar();
});

test("si no cargan los proyectos, se dice y se puede reintentar", async () => {
  const p = await preparar("CambioEquipo", { ticket: aprobado(), fallan: { getProjects: corte() } });
  let html = p.render();
  assert.match(html, /No se pudieron cargar los proyectos del cliente/);
  assert.doesNotMatch(html, /El cliente no tiene proyectos/);
  p.failures.delete("getProjects");
  html = await p.press("Reintentar");
  assert.match(html, /Portal web/);
  assert.doesNotMatch(html, /No se pudieron cargar los proyectos/);
});

test("si no carga el equipo, se dice y se puede reintentar", async () => {
  const p = await preparar("CambioEquipo", { ticket: aprobado(), fallan: { getUsers: corte() } });
  assert.match(p.render(), /No se pudo cargar el equipo para elegir responsable/);
  assert.ok(p.buttons.has("Reintentar"));
});

test("si el rechazo no llega, al reintentar se ofrece el mismo motivo", async () => {
  const p = await preparar("CambioCliente", { ticket: estimado(), fallan: { decideChange: corte() } });
  await p.press("Rechazar");
  await p.esperar();
  assert.equal(p.avisos.at(-1)[1], "No se pudo registrar tu decisión");
  p.failures.delete("decideChange");
  await p.press("Rechazar");
  await p.esperar();
  const motivos = p.pedidos.filter(([tipo]) => tipo === "motivo").map(([, o]) => o.initialValue);
  assert.deepEqual(motivos, ["", "Esperaba menos horas"]);
  assert.deepEqual(enviados(p, "decideChange").at(-1), [41, "rejected", "Esperaba menos horas"]);
});
