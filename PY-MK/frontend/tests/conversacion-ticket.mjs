// D-29: la conversación de un ticket en el portal. Los mensajes salen en orden, el cliente
// responde, y si falla el envío lo escrito se conserva. Que una nota interna no llegue al
// cliente lo demuestra el servidor (tests/test_conversacion_ticket_portal.py): aquí se ve
// que la pantalla muestra lo que el servidor manda, sin inventar nada.
import assert from "node:assert/strict";
import { test } from "node:test";
import { montar } from "./soporte/pantalla.mjs";

const reales = ["components/ninja-dev/etiquetas", "components/portal/etiquetas", "components/portal/conversacion-ticket", "components/portal/filtro-lista"];
const navegacion = { useSearchParams: () => new URLSearchParams(""), usePathname: () => "/portal/tickets", useRouter: () => ({ replace() {} }) };
const base = {
  id: 7, client_id: 1, title: "No hay internet", description: "Desde el lunes", kind: "incidencia",
  priority: "medium", status: "pending", opened_at: "2026-12-26T14:00:00", resolution: null, system_id: null,
};
const eventos = [
  // Llegan desordenados a propósito: la pantalla los pone en el orden en que pasaron.
  { id: 3, ticket_id: 7, event_type: "team_reply", notes: "¿Desde cuándo pasa?", created_at: "2026-12-26T15:00:00" },
  { id: 2, ticket_id: 7, event_type: "status_change", from_status: "open", to_status: "pending", created_at: "2026-12-26T15:00:00" },
  { id: 1, ticket_id: 7, event_type: "client_message", notes: "Primer aviso", created_at: "2026-12-26T14:30:00" },
];
const corte = () => new TypeError("Sin conexión");

async function abrir({ detalle = { ...base, events: eventos }, envio, relectura } = {}) {
  const t = await montar("app/(portal)/portal/tickets/page.tsx", {
    reales,
    fixtures: { "next/navigation": navegacion },
    api: {
      getClientSystems: { systems: [] },
      getSupportTickets: [base],
      getSupportTicket: relectura ?? detalle,
      sendTicketMessage: envio ?? ((id, text) => ({ id: 9, ticket_id: id, event_type: "client_message", notes: text, created_at: "2026-12-27T10:00:00" })),
    },
  });
  t.render();
  await t.press("No hay internet");
  return t;
}

test("la conversación sale en el orden en que pasó", async () => {
  const t = await abrir();
  const html = t.render();
  const orden = ["Primer aviso", "Cambio de estado", "¿Desde cuándo pasa?"].map((texto) => html.indexOf(texto));
  assert.ok(orden.every((i) => i > 0), html);
  assert.deepEqual([...orden].sort((a, b) => a - b), orden);
  assert.match(html, /Tú · /);
  assert.match(html, /Equipo de soporte · /);
});

test("si falla el envío, lo escrito sigue en el campo y se puede reintentar", async () => {
  const t = await abrir();
  t.type("Tu respuesta", "Sigue sin funcionar");
  t.failures.set("sendTicketMessage", corte());
  let html = await t.enviar("Enviar respuesta");
  assert.match(html, /Sigue sin funcionar<\/textarea>/);
  assert.doesNotMatch(html, /Enviando…/);
  // Cerrar y volver a abrir el ticket tampoco lo borra.
  t.modals.get("Ticket #7")();
  t.render();
  html = await t.press("No hay internet");
  assert.match(html, /Sigue sin funcionar<\/textarea>/);
  t.failures.delete("sendTicketMessage");
  t.calls.length = 0;
  html = await t.enviar("Enviar respuesta");
  assert.deepEqual(t.llamadas.filter(([n]) => n === "sendTicketMessage").at(-1), ["sendTicketMessage", [7, "Sigue sin funcionar"]]);
  assert.doesNotMatch(html, /Sigue sin funcionar<\/textarea>/);
});

test("al responder, el mensaje y el nuevo estado se ven sin recargar", async () => {
  let leido = 0;
  const actualizado = {
    ...base, status: "open",
    events: [...eventos,
      { id: 9, ticket_id: 7, event_type: "client_message", notes: "Ya probé reiniciar", created_at: "2026-12-27T10:00:00" },
      { id: 10, ticket_id: 7, event_type: "status_change", from_status: "pending", to_status: "open", created_at: "2026-12-27T10:00:00" }],
  };
  const t = await abrir({ relectura: () => (leido++ ? actualizado : { ...base, events: eventos }) });
  t.type("Tu respuesta", "  Ya probé reiniciar  ");
  const html = await t.enviar("Enviar respuesta");
  assert.deepEqual(t.llamadas.find(([n]) => n === "sendTicketMessage"), ["sendTicketMessage", [7, "Ya probé reiniciar"]]);
  assert.ok(html.indexOf("Ya probé reiniciar") > html.indexOf("¿Desde cuándo pasa?"));
  assert.match(html, /<textarea[^>]*><\/textarea>/);
});

test("si no se puede releer el ticket, el mensaje enviado igual se ve", async () => {
  let leido = 0;
  const t = await abrir({ relectura: () => { if (leido++) throw corte(); return { ...base, events: eventos }; } });
  t.type("Tu respuesta", "Gracias");
  const html = await t.enviar("Enviar respuesta");
  assert.match(html, /<p[^>]*>Gracias<\/p>/);
});

test("un mensaje vacío no se envía", async () => {
  const t = await abrir();
  t.type("Tu respuesta", "   ");
  await t.enviar("Enviar respuesta");
  assert.equal(t.calls.includes("sendTicketMessage"), false);
});

test("un ticket cerrado se lee pero no admite respuesta", async () => {
  const t = await abrir({ detalle: { ...base, status: "closed", resolution: "Cambiamos el router", events: eventos } });
  const html = t.render();
  assert.match(html, /Primer aviso/);
  assert.match(html, /Este ticket está cerrado. Si el problema sigue, abre un ticket nuevo./);
  assert.equal(t.fields.has("Tu respuesta"), false);
});
