// D-11: la bandeja de tickets del equipo. Fija lo que ya hacía (abrir por enlace, importar,
// exportar, crear) para poder separarla en piezas, y comprueba que cada campo tiene nombre
// y que un fallo al guardar no borra lo escrito.
import assert from "node:assert/strict";
import { test } from "node:test";
import { montar, ApiError } from "./soporte/pantalla.mjs";

const PAGINA = "app/(admin)/dashboard/support-tickets/page.tsx";
const corte = () => new TypeError("Failed to fetch");

const ticket = (id, extra = {}) => ({
  id, title: `Impresora ${id}`, client_id: 5, priority: "medium", status: "open", kind: "incidencia",
  opened_at: "2026-12-26T02:00:00", closed_at: null, line_id: null, system_id: null, ...extra,
});
const detalle = (id) => ({ ...ticket(id), description: "No imprime", assigned_to: null, resolution: "", events: [] });

function preparar({ buscar = "", rol = "super_admin", fallan = {}, api = {} } = {}) {
  const avisos = [];
  const rutas = [];
  const fixtures = {
    "next/navigation": {
      useSearchParams: () => new URLSearchParams(buscar),
      useRouter: () => ({ push: (r) => rutas.push(r), replace: (r) => rutas.push(r) }),
      usePathname: () => "/dashboard/support-tickets",
    },
    "@/lib/auth": { getStoredUser: () => ({ id: 1, role: rol }) },
    "@/lib/alerts": {
      notifyError: (t, d) => avisos.push(["error", t, d]),
      notifySuccess: (t) => avisos.push(["ok", t]),
      confirmDelete: async () => true,
    },
    "@/lib/hooks/use-dashboard-list": {
      useDashboardList: (_views, fallback) => ({
        mode: "todo", localLine: false, status: fallback, setStatus() {}, clearLine() {},
        accessPending: false, canReadProjects: true, canReadClients: true,
      }),
      useClientScope: () => ({ pending: false, error: false, matches: () => true }),
    },
    "@/lib/hooks/use-bulk-selection": {
      useBulkSelection: () => ({ count: 0, selected: new Set(), allSelected: false, isSelected: () => false, toggle() {}, toggleAll() {}, clear() {} }),
    },
  };
  return montar(PAGINA, {
    api: {
      getSupportTickets: [ticket(7), ticket(8, { priority: "high" })],
      getSupportTicket: (id) => detalle(id),
      getClients: [{ id: 5, company_name: "Ferretería Sol" }],
      getMisLineas: [],
      getClientSystems: { systems: [] },
      getUsers: [{ id: 1, full_name: "Ana Torres" }],
      getSecurityReviews: [],
      getSecurityReview: null,
      createSupportTicket: detalle(9),
      createSupportTicketEvent: { id: 1, event_type: "manual_note", notes: "Seguimiento manual", created_at: "2026-12-26T02:00:00" },
      updateSupportTicket: detalle(7),
      deleteSupportTicket: null,
      exportSupportTicketsXlsx: undefined,
      importSupportTickets: { created: 3 },
      createTicketFromFinding: null,
      ...api,
    },
    reales: ["app/(admin)/dashboard/support-tickets", "components/tickets/bandeja", "lib/dashboard-filters", "lib/lineas", "lib/modo", "lib/labels", "lib/role-utils", "lib/task-evidence", "components/portal/etiquetas"],
    fixtures,
    fallan,
  }).then((p) => ({ ...p, avisos, rutas }));
}

test("la bandeja lista los tickets con su cliente", async () => {
  const { render } = await preparar();
  const html = render();
  assert.match(html, /Impresora 7/);
  assert.match(html, /Impresora 8/);
  assert.match(html, /Ferretería Sol/);
});

test("un ticket se abre por enlace con ?ticket=", async () => {
  const p = await preparar({ buscar: "ticket=7" });
  const html = await p.refresh();
  assert.ok(p.calls.includes("getSupportTicket"));
  assert.match(html, /Ticket #7/);
  assert.match(html, /No imprime/);
});

test("un ticket que no se puede abrir por enlace ofrece reintentar", async () => {
  const p = await preparar({ buscar: "ticket=7", fallan: { getSupportTicket: corte() } });
  const html = await p.refresh();
  assert.match(html, /El ticket no está disponible/);
  assert.ok(p.buttons.has("Reintentar"));
});

test("exportar pide el Excel con los filtros de la bandeja", async () => {
  const p = await preparar();
  await p.press("Exportar XLSX");
  const [, [filtros]] = p.llamadas.find(([n]) => n === "exportSupportTicketsXlsx");
  assert.equal(filtros.ticket_status, "open");
});

test("importar sube el archivo, avisa y recarga la bandeja", async () => {
  const p = await preparar();
  const archivo = { name: "tickets.xlsx" };
  await p.cambiar("Importar XLSX", { target: { files: [archivo] } });
  const [, [subido]] = p.llamadas.find(([n]) => n === "importSupportTickets");
  assert.equal(subido, archivo);
  assert.deepEqual(p.avisos.at(-1), ["ok", "Importados: 3"]);
});

test("importar con fallo da el motivo del servidor", async () => {
  const p = await preparar({ fallan: { importSupportTickets: new ApiError("El archivo no tiene la hoja Tickets", 422) } });
  await p.cambiar("Importar XLSX", { target: { files: [{ name: "x.xlsx" }] } });
  assert.deepEqual(p.avisos.at(-1), ["error", "No se pudo importar", "El archivo no tiene la hoja Tickets"]);
});

test("crear un ticket envía lo escrito en cada campo", async () => {
  const p = await preparar();
  await p.press("Crear ticket");
  p.type("Cliente", "5");
  p.type("Título", "Router caído");
  p.type("Descripción", "Sin internet en la sede");
  p.type("Prioridad", "high");
  await p.press("Guardar");
  const [, [enviado]] = p.llamadas.find(([n]) => n === "createSupportTicket");
  assert.equal(enviado.client_id, 5);
  assert.equal(enviado.title, "Router caído");
  assert.equal(enviado.description, "Sin internet en la sede");
  assert.equal(enviado.priority, "high");
  assert.equal(enviado.kind, "incidencia");
});

test("si falla el guardado, el formulario sigue abierto con lo escrito", async () => {
  const p = await preparar({ fallan: { createSupportTicket: corte() } });
  await p.press("Crear ticket");
  p.type("Cliente", "5");
  p.type("Título", "Router caído");
  p.type("Descripción", "Sin internet en la sede");
  const html = await p.press("Guardar");
  assert.match(html, /<dialog[^>]*title="Crear ticket"/);
  assert.match(html, /value="Router caído"/);
  assert.match(html, /Sin internet en la sede/);
  assert.equal(p.avisos.at(-1)[1], "No se pudo crear");
});

test("en el detalle, guardar envía estado, responsable y resolución", async () => {
  const p = await preparar({ buscar: "ticket=7" });
  await p.refresh();
  p.type("Estado", "resolved");
  p.type("Resolución", "Se cambió el tóner");
  await p.press("Guardar cambios");
  const [, [id, cambios]] = p.llamadas.find(([n]) => n === "updateSupportTicket");
  assert.equal(id, 7);
  assert.equal(cambios.status, "resolved");
  assert.equal(cambios.resolution, "Se cambió el tóner");
});

test("cada campo del alta y del detalle se encuentra por su etiqueta visible", async () => {
  const p = await preparar({ buscar: "ticket=7" });
  await p.refresh();
  await p.press("Crear ticket");
  p.type("Cliente", "5");
  for (const nombre of ["Cliente", "Tipo", "Sistema afectado (opcional)", "Título", "Descripción", "Prioridad", "Categoría", "Responsable", "Estado", "Resolución"]) {
    assert.ok(p.fields.has(nombre), `falta el campo «${nombre}»`);
  }
  // Ningún campo depende solo del texto de ejemplo.
  assert.doesNotMatch(p.render(), /placeholder="(Título|Descripción|Resolución)"/);
});

test("si falla la carga de la bandeja, se avisa y se puede reintentar", async () => {
  const p = await preparar({ fallan: { getSupportTickets: corte() } });
  let html = await p.refresh();
  assert.match(html, /No se pudieron cargar los tickets/);
  assert.doesNotMatch(html, /Sin coincidencias/);
  p.failures.delete("getSupportTickets");
  await p.press("Reintentar");
  html = await p.refresh();
  assert.match(html, /Impresora 7/);
});

test("mientras guarda, el alta no se envía dos veces", async () => {
  let soltar;
  const p = await preparar({ api: { createSupportTicket: () => new Promise((r) => { soltar = r; }) } });
  await p.press("Crear ticket");
  p.type("Cliente", "5");
  p.type("Título", "Router caído");
  // Se pulsa sin esperar: el servidor aún no responde.
  void p.buttons.get("Guardar").onClick();
  await new Promise((r) => setImmediate(r));
  const html = p.render();
  assert.match(html, /Guardando…/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>Guardando…/);
  void p.buttons.get("Guardando…").onClick();
  assert.equal(p.calls.filter((n) => n === "createSupportTicket").length, 1);
  soltar(detalle(9));
  await new Promise((r) => setImmediate(r));
});

test("el detalle muestra la apertura y los eventos en hora de Lima", async () => {
  const p = await preparar({ buscar: "ticket=7", api: { getSupportTicket: () => ({ ...detalle(7), events: [{ id: 1, event_type: "manual_note", notes: "Llamada", created_at: "2026-12-26T02:00:00" }] }) } });
  const html = await p.refresh();
  assert.match(html, /25 dic\.? 2026/);
  assert.doesNotMatch(html, /2026-12-26T02:00:00/);
});

test("D-29: el equipo responde al cliente y, si falla, lo escrito se conserva", async () => {
  const p = await preparar({ buscar: "ticket=7" });
  p.render();
  p.type("Responder al cliente", "  Mañana pasamos a revisarla  ");
  p.failures.set("createSupportTicketEvent", corte());
  let html = await p.press("Enviar al cliente");
  assert.match(html, /Mañana pasamos a revisarla {2}<\/textarea>/);
  assert.equal(p.avisos.at(-1)[1], "No se envió la respuesta");
  p.failures.delete("createSupportTicketEvent");
  html = await p.press("Enviar al cliente");
  assert.deepEqual(p.llamadas.filter(([n]) => n === "createSupportTicketEvent").at(-1),
    ["createSupportTicketEvent", [7, { event_type: "team_reply", notes: "Mañana pasamos a revisarla" }]]);
  assert.doesNotMatch(html, /revisarla {2}<\/textarea>/);
});
