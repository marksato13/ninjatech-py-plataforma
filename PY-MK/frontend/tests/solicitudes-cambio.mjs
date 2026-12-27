// D-18: solicitudes de cambio en piezas (equipo y cliente). Estimar, convertir, aprobar y
// rechazar conservan sus reglas; un fallo no borra la estimación ni el motivo, y nada se
// envía dos veces. Todos los datos son inventados.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { montar } from "./soporte/pantalla.mjs";

const BASE = { id: 40, client_id: 3, kind: "cambio", title: "Reporte en PDF inventado", estimate_hours: null, estimate_note: null, client_decision: null, converted_project_id: null };
const PROYECTOS = [{ id: 3, client_id: 3, name: "Portal inventado" }, { id: 4, client_id: 9, name: "De otro cliente" }];
const USUARIOS = [{ id: 5, full_name: "Ana Inventada", is_active: true, role_code: "admin" }, { id: 6, full_name: "Cliente Ficticio", is_active: true, role_code: "client" }];

function alertas() {
  const registro = { errores: [], exitos: [], motivos: [] };
  return {
    registro,
    modulo: {
      notifyError: (t) => registro.errores.push(t),
      notifySuccess: (t) => registro.exitos.push(t),
      confirmApprove: async () => true,
      askReason: async (o) => { registro.motivos.push(o.inicial); return "Esperaba menos horas"; },
    },
  };
}

function equipo(ticket, { esAdmin = true, api = {}, fallan = {} } = {}) {
  const a = alertas();
  const actualizados = [];
  return montar("components/tickets/cambio/equipo.tsx", {
    api: { estimateChange: (id, v) => ({ ...ticket, estimate_hours: v.hours, estimate_note: v.note }), convertChange: () => ({ ...ticket, converted_project_id: 3 }), getProjects: PROYECTOS, getUsers: USUARIOS, ...api },
    reales: ["components/tickets/cambio", "components/portal/etiquetas"],
    fixtures: { "@/lib/alerts": a.modulo },
    fallan,
    mutaciones: true,
    exportar: "CambioEquipo",
    props: { ticket, esAdmin, onActualizado: (t) => actualizados.push(t) },
  }).then((p) => Object.assign(p, { alertas: a.registro, actualizados }));
}

function cliente(ticket, { api = {}, fallan = {} } = {}) {
  const a = alertas();
  return montar("components/tickets/cambio/cliente.tsx", {
    api: { decideChange: (id, decision, note) => ({ ...ticket, client_decision: decision, client_decision_note: note }), ...api },
    reales: ["components/tickets/cambio", "components/portal/etiquetas"],
    fixtures: { "@/lib/alerts": a.modulo },
    fallan,
    mutaciones: true,
    exportar: "CambioCliente",
    props: { ticket, onActualizado: () => {} },
  }).then((p) => Object.assign(p, { alertas: a.registro }));
}

const llamadas = (p, nombre) => p.llamadas.filter(([n]) => n === nombre).map(([, args]) => args);

test("el equipo estima con los campos por su nombre", async () => {
  const p = await equipo(BASE);
  p.type("Horas estimadas", "12.5");
  p.type("Qué incluye la estimación (opcional, lo ve el cliente)", "  Diseño y pruebas  ");
  await p.enviar("Enviar estimación");
  await p.esperar();
  assert.deepEqual(llamadas(p, "estimateChange"), [[40, { hours: 12.5, note: "Diseño y pruebas" }]]);
  assert.deepEqual(p.alertas.exitos, ["Estimación enviada al cliente"]);
  assert.equal(p.actualizados[0].estimate_hours, 12.5);
});

test("unas horas fuera de rango no se envían", async () => {
  const p = await equipo(BASE);
  for (const horas of ["0", "0.2", "10000", "abc", ""]) {
    p.type("Horas estimadas", horas);
    await p.enviar("Enviar estimación");
  }
  assert.deepEqual(llamadas(p, "estimateChange"), []);
});

test("la estimación no se envía dos veces aunque se pulse otra vez mientras sale", async () => {
  const p = await equipo(BASE, { api: { estimateChange: (id, v) => new Promise((r) => setTimeout(r, 30, { ...BASE, estimate_hours: v.hours })) } });
  p.type("Horas estimadas", "8");
  await Promise.all([p.enviar("Enviar estimación"), p.enviar("Enviar estimación"), p.enviar("Enviar estimación")]);
  await p.esperar();
  assert.equal(llamadas(p, "estimateChange").length, 1);
});

test("si el envío falla, las horas y la nota siguen escritas para reenviarlas", async () => {
  const p = await equipo(BASE, { fallan: { estimateChange: new Error("Sin conexión") } });
  p.type("Horas estimadas", "6");
  p.type("Qué incluye la estimación (opcional, lo ve el cliente)", "Ajuste del reporte");
  await p.enviar("Enviar estimación");
  const html = await p.esperar();
  assert.match(p.alertas.errores[0], /No se pudo enviar la estimación\. Lo escrito sigue aquí\./);
  assert.match(html, /value="6"/);
  assert.match(html, />Ajuste del reporte<\/textarea>/);
  p.failures.delete("estimateChange");
  await p.enviar("Enviar estimación");
  await p.esperar();
  assert.deepEqual(llamadas(p, "estimateChange").at(-1), [40, { hours: 6, note: "Ajuste del reporte" }]);
});

test("tras un rechazo, el equipo reestima y el cliente vuelve a decidir", async () => {
  const p = await equipo({ ...BASE, estimate_hours: 20, client_decision: "rejected", client_decision_note: "Muy caro" });
  const html = p.render();
  assert.match(html, /Reestimar \(horas\)/);
  assert.match(html, /Al reestimar, el cliente vuelve a decidir\./);
  assert.match(html, /«Muy caro»/);
  p.type("Reestimar (horas)", "14");
  await p.enviar("Enviar nueva estimación");
  await p.esperar();
  assert.deepEqual(p.alertas.exitos, ["Estimación nueva enviada al cliente"]);
});

test("un cambio aprobado no se reestima; solo administración lo convierte", async () => {
  const aprobado = { ...BASE, estimate_hours: 10, client_decision: "approved" };
  const colaborador = await equipo(aprobado, { esAdmin: false });
  let html = colaborador.render();
  assert.doesNotMatch(html, /Horas estimadas|Reestimar|Convertir en tarea/);
  assert.match(html, /Un administrador lo convertirá en tarea de un proyecto\./);
  assert.ok(!colaborador.calls.includes("getProjects"));

  const admin = await equipo(aprobado);
  html = admin.render();
  assert.doesNotMatch(html, /Reestimar/);
  assert.match(html, /Portal inventado/);
  assert.doesNotMatch(html, /De otro cliente|Cliente Ficticio/);
  admin.type("Proyecto", "3");
  admin.type("Responsable de la tarea", "5");
  await admin.enviar("Convertir en tarea");
  await admin.esperar();
  assert.deepEqual(llamadas(admin, "convertChange"), [[40, { assigned_user_id: 5, project_id: 3, project_name: null }]]);
});

test("convertir a un proyecto nuevo pide su nombre", async () => {
  const p = await equipo({ ...BASE, estimate_hours: 10, client_decision: "approved" });
  await p.cambiar("Proyecto nuevo", {});
  p.type("Nombre del proyecto nuevo (mínimo 3 caracteres)", "ab");
  p.type("Responsable de la tarea", "5");
  await p.enviar("Convertir en tarea");
  assert.deepEqual(llamadas(p, "convertChange"), []);
  p.type("Nombre del proyecto nuevo (mínimo 3 caracteres)", " Reportes 2027 ");
  await p.enviar("Convertir en tarea");
  await p.esperar();
  assert.deepEqual(llamadas(p, "convertChange"), [[40, { assigned_user_id: 5, project_id: null, project_name: "Reportes 2027" }]]);
});

test("si no cargan los proyectos o el equipo, se dice y se puede reintentar", async () => {
  const p = await equipo({ ...BASE, estimate_hours: 10, client_decision: "approved" }, { fallan: { getProjects: new Error("Sin conexión") } });
  const html = p.render();
  assert.match(html, /No se pudieron cargar los proyectos o el equipo\./);
  assert.match(html, /No se pudieron cargar los proyectos<\/option>/);
  p.failures.delete("getProjects");
  await p.press("Reintentar");
  assert.match(await p.refresh(), /Portal inventado/);
});

test("un cambio convertido solo enlaza al proyecto", async () => {
  const p = await equipo({ ...BASE, estimate_hours: 10, client_decision: "approved", converted_project_id: 3 });
  const html = p.render();
  assert.match(html, /href="\/dashboard\/projects\/3"/);
  assert.doesNotMatch(html, /Horas estimadas|Convertir en tarea/);
});

test("el cliente aprueba una estimación que espera su respuesta", async () => {
  const p = await cliente({ ...BASE, estimate_hours: 10 });
  assert.match(p.render(), /10 h/);
  await p.press("Aprobar");
  await p.esperar();
  assert.deepEqual(llamadas(p, "decideChange"), [[40, "approved", null]]);
});

test("si el rechazo no llega, el motivo se ofrece otra vez escrito", async () => {
  const p = await cliente({ ...BASE, estimate_hours: 10 }, { fallan: { decideChange: new Error("Sin conexión") } });
  await p.press("Rechazar");
  const html = await p.esperar();
  assert.deepEqual(llamadas(p, "decideChange"), [[40, "rejected", "Esperaba menos horas"]]);
  assert.match(html, /Tu rechazo no se envió\./);
  p.failures.delete("decideChange");
  await p.press("Rechazar");
  await p.esperar();
  assert.deepEqual(p.alertas.motivos, ["", "Esperaba menos horas"]);
  assert.equal(llamadas(p, "decideChange").length, 2);
});

test("sin estimación, o ya decidido, el cliente no tiene botones", async () => {
  const sin = await cliente(BASE);
  assert.match(sin.render(), /El equipo está estimando cuánto trabajo lleva/);
  assert.ok(!sin.buttons.has("Aprobar"));
  const decidido = await cliente({ ...BASE, estimate_hours: 10, client_decision: "approved" });
  assert.ok(!decidido.buttons.has("Aprobar") && !decidido.buttons.has("Rechazar"));
  assert.match(decidido.render(), /Aprobado\. El equipo lo está planificando\./);
});

test("las piezas no llevan estilos en línea y el archivo de antes solo las reexporta", () => {
  const dir = new URL("../src/components/tickets/", import.meta.url);
  for (const pieza of ["cambio/comunes", "cambio/equipo", "cambio/cliente"]) {
    assert.doesNotMatch(readFileSync(new URL(`${pieza}.tsx`, dir), "utf8"), /style=\{/, pieza);
  }
  const barril = readFileSync(new URL("solicitud-cambio.tsx", dir), "utf8");
  for (const nombre of ["AvisoGarantia", "BadgeFase", "BadgeTipo", "CambioEquipo", "CambioCliente"]) assert.match(barril, new RegExp(nombre));
});
