import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import { estados } from "./soporte/estados.mjs";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

function load(file, fixtures = {}) {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => fixtures[name] ?? estados[name] ?? require(name), exports);
  return exports;
}

const ficha = "app/(admin)/dashboard/clients/[id]/";
const hoy = "2026-12-24";
const queue = load("app/(admin)/dashboard/work-requests/queue.ts");
const etiquetas = { ...load("components/ordenes/etiquetas.ts"), diaDeLima: (d = 0) => (d ? "2026-12-31" : hoy) };
const formatos = load("components/ninja-dev/etiquetas.ts");
const labels = load("lib/labels.ts");
const cifras = load(ficha + "cifras.ts", { "@/lib/labels": labels, "../../work-requests/queue": queue });
const Icono = () => null;
const enlace = ({ href, children }) => React.createElement("a", { href }, children);
const QK = new Proxy({}, { get: (_, key) => () => [key] });

const pago = { id: 1, project_id: 3, project_name: "Web nueva", title: "Anticipo", amount: "1500.00", currency: "PEN",
  due_date: "2026-12-01", status: "pending", overdue: true, note: null, paid_at: null };
const pagos = { client_id: 7, milestones: [pago, { ...pago, id: 2, title: "Cierre", status: "paid", overdue: false }],
  totals: [{ currency: "PEN", total: "3000.00", paid: "1500.00", pending: "1500.00" }] };
const cotizacion = { id: 4, request_id: 12, number: "COT-12-2", version: 2, status: "sent", currency: "PEN",
  total: "120.00", valid_until: "2026-12-30" };
const solicitud = { id: 12, client_id: 7, title: "Instalar cámaras", status: "quoted" };
const proyecto = { id: 3, client_id: 7, name: "Web nueva", status: "active" };

/** Dibuja la ficha y anota qué consultas pide. */
function render({ role = "admin", sin = [], vista, datos = {}, falla } = {}) {
  const pedidas = [];
  const leidas = new Set();
  const data = {
    client: { id: 7, company_name: "Empresa", commercial_status: "active" }, clientPayments: pagos,
    clientQuotes: [cotizacion], clientWorkRequests: [solicitud],
    projects: [proyecto, { ...proyecto, id: 9, client_id: 8 }], ...datos,
  };
  const query = {
    useQueryClient: () => ({}),
    useQuery({ queryKey: [clave], enabled = true, select }) {
      if (enabled) pedidas.push(clave);
      const isError = clave === falla;
      const valor = enabled && !isError ? data[clave] : undefined;
      return { get data() { leidas.add(clave); return valor && select ? select(valor) : valor; }, isError, isLoading: false, refetch() {} };
    },
  };
  const lector = role === "collaborator" ? ["clients", "projects", "devices", "systems", "tickets"]
    : ["clients", "projects", "quotes", "services", "devices", "systems", "tickets", "reviews", "users"];
  const canRead = (codigo) => lector.includes(codigo) && !sin.includes(codigo);
  const piezas = load("components/ordenes/piezas.tsx", {
    "./etiquetas": etiquetas, "./ordenes.module.css": {}, "@/components/ninja-dev/etiquetas": formatos,
  });
  const comunes = {
    "next/link": enlace, "@tanstack/react-query": query, "@/lib/api": {}, "@/lib/query-keys": { QK },
    "lucide-react": new Proxy({}, { get: () => Icono }),
  };
  const panel = load(ficha + "panel-comercial.tsx", {
    ...comunes, "@/components/ninja-dev/etiquetas": formatos, "@/components/ordenes/etiquetas": etiquetas,
    "@/components/ordenes/piezas": piezas,
    "@/components/tracking/hitos-de-pago": { ESTADO_PAGO: {
      pending: { label: "Pendiente", cls: "" }, invoiced: { label: "Facturado", cls: "" }, paid: { label: "Pagado", cls: "" } } },
    "../../work-requests/queue": queue, "./cifras": cifras,
  });
  const compartidas = {
    ...comunes, "./cifras": cifras, "@/lib/labels": labels, "@/lib/alerts": {}, "@/lib/consolas": { consolaConectada: () => false },
    "@/lib/role-utils": { getStatusBadgeClass: () => "", formatClientStatus: (s) => s }, "@/components/ui/aviso-simulado": {},
  };
  const Page = load(ficha + "page.tsx", {
    ...compartidas,
    "./resumen": load(ficha + "resumen.tsx", compartidas), "./soporte": load(ficha + "soporte.tsx", compartidas),
    "./tabla-editable": load(ficha + "tabla-editable.tsx", compartidas),
    "./formulario-alta": load(ficha + "formulario-alta.tsx", {
      ...compartidas, "@/components/ui/modal": { Modal: ({ isOpen, children }) => (isOpen ? children : null) } }),
    "./use-editable-rows": load(ficha + "use-editable-rows.ts", comunes),
    "next/navigation": { useParams: () => ({ id: "7" }), useSearchParams: () => new URLSearchParams(vista ? { vista } : {}) },
    "@/components/commercial/access": { useCommercialAccess: () => ({
      viewer: { role }, canRead, canWrite: (c) => role !== "collaborator" && canRead(c), has: () => true }) },
    "./panel-comercial": panel, "@/lib/capsulas": { capsulaActiva: () => false },
    "@/components/dashboard/acceso-cliente": { AccesoCliente: () => "Acceso" },
    "@/components/dashboard/client-projects": { ClientProjects: () => "Lista de proyectos" },
    "@/components/ninja-dev/sistemas-lista": { SistemasLista: () => "Lista de sistemas" },
  }).default;
  return { html: renderToStaticMarkup(React.createElement(Page)), pedidas, leidas };
}

const texto = (html) => html.replace(/<[^>]+>/g, " ").replace(/\u00a0/g, " ").replace(/\s+/g, " ");
const botones = (html, clase) => [...html.matchAll(new RegExp(`<button[^>]*class="${clase}[^>]*>([^<]+)`, "g"))].map((m) => m[1]);

test("El resumen abre con lo que debe el cliente, sus cotizaciones y solo sus proyectos", () => {
  const { html, pedidas } = render();
  const leido = texto(html);
  assert.match(leido, /Por cobrar S\/ 1,500\.00 1 pago vencido/);
  assert.match(leido, /Cotizaciones por responder 1 La primera vence el/);
  assert.match(leido, /Proyectos 1 Activo: 1/);
  for (const clave of ["clientPayments", "clientQuotes", "projects"]) assert.ok(pedidas.includes(clave), clave);
  assert.ok(!pedidas.includes("clientWorkRequests"), "las solicitudes solo se piden en Cotizaciones");
});

test("Las secciones caben en una fila y las vistas de cada una se muestran debajo", () => {
  assert.deepEqual(botones(render().html, "tab "), ["Resumen", "Datos", "Comercial", "Proyectos", "Soporte"]);
  assert.deepEqual(botones(render().html, "subtab"), []);
  const { html } = render({ vista: "payments" });
  assert.deepEqual(botones(html, "subtab"), ["Cotizaciones", "Pagos", "Servicios"]);
  assert.match(html, /aria-pressed="true"[^>]*>Comercial/);
  assert.match(html, /aria-pressed="true"[^>]*>Pagos/);
});

test("El colaborador no ve pagos ni cotizaciones, tampoco escribiendo la dirección", () => {
  for (const vista of [undefined, "payments", "quotes"]) {
    const { html, pedidas } = render({ role: "collaborator", vista });
    assert.doesNotMatch(html, /Por cobrar|Cotizaci|S\//);
    assert.ok(!pedidas.includes("clientPayments") && !pedidas.includes("clientQuotes"));
  }
});

test("Sin acceso a un módulo no se pide su información", () => {
  assert.ok(!render({ sin: ["projects"] }).pedidas.some((c) => c === "clientPayments" || c === "projects"));
  assert.ok(!render({ sin: ["quotes"], vista: "quotes" }).pedidas.some((c) => /Quotes|WorkRequests/.test(c)));
});

test("Una vista desconocida en la dirección abre el resumen", () => {
  for (const vista of ["nada", "constructor", "integrations"]) assert.match(render({ vista }).html, /Por cobrar/);
});

test("Pagos lista los de todos los proyectos con enlace a cada uno", () => {
  const { html } = render({ vista: "payments" });
  assert.match(texto(html), /S\/ 1,500\.00 por cobrar de S\/ 3,000\.00\. Ya pagó S\/ 1,500\.00/);
  assert.match(html, /href="\/dashboard\/projects\/3"[^>]*>Web nueva/);
  assert.match(texto(html), /Pendiente Vencido/);
  assert.ok(html.indexOf("Anticipo") < html.indexOf("Cierre"));
  const alReves = { ...pagos, milestones: [...pagos.milestones].reverse() };
  const otra = render({ vista: "payments", datos: { clientPayments: alReves } }).html;
  assert.ok(otra.indexOf("Anticipo") < otra.indexOf("Cierre"), "lo pagado va al final");
});

test("Cotizaciones muestra la última versión de cada solicitud y las que aún no tienen", () => {
  const previa = { ...cotizacion, id: 2, number: "COT-12-1", version: 1, status: "superseded" };
  const { html } = render({ vista: "quotes", datos: {
    clientQuotes: [previa, cotizacion], clientWorkRequests: [solicitud, { ...solicitud, id: 13, title: "Otra", status: "new" }] } });
  assert.match(html, /href="\/dashboard\/quotes\/4"/);
  assert.doesNotMatch(html, /quotes\/2"/);
  assert.match(texto(html), /1 versión anterior/);
  assert.match(texto(html), /Otra Sin cotización Nueva/);
});

test("Cotizaciones se entera de sus datos aunque las solicitudes sigan cargando", () => {
  const { html, leidas } = render({ vista: "quotes", datos: { clientWorkRequests: undefined } });
  assert.match(html, /Cargando cotizaciones/);
  assert.ok(leidas.has("clientQuotes"), "sin leer data, la consulta no vuelve a dibujar la vista");
});

test("Un fallo no se confunde con «no hay»", () => {
  assert.match(texto(render({ falla: "clientPayments" }).html), /Por cobrar – No se pudo cargar/);
  assert.match(render({ vista: "payments", falla: "clientPayments" }).html, /No se pudieron cargar los pagos[\s\S]*Reintentar/);
  assert.match(render({ vista: "quotes", falla: "clientWorkRequests" }).html, /No se pudieron cargar las cotizaciones/);
  const vacio = { clientPayments: { client_id: 7, milestones: [], totals: [] }, clientQuotes: [], projects: [] };
  assert.match(texto(render({ datos: vacio }).html), /Por cobrar S\/ 0\.00 Nada pendiente .*0 Ninguna en espera .*0 Todavía no tiene/);
});

test("Una cotización enviada que venció ayer ya no espera respuesta, y las monedas no se suman", () => {
  assert.deepEqual(cifras.resumenDeCotizaciones([{ ...cotizacion, valid_until: "2026-12-23" }], hoy), { enEspera: 0, vence: null, borradores: 0 });
  const dos = { ...pagos, totals: [...pagos.totals, { currency: "USD", total: "200.00", paid: "0.00", pending: "200.00" }] };
  assert.match(texto(render({ datos: { clientPayments: dos } }).html), /S\/ 1,500\.00 USD 200\.00|S\/ 1,500\.00 \$ ?200\.00|S\/ 1,500\.00 US\$ ?200\.00/);
});

test("Sedes, contactos y servicios se editan solo con permiso", () => {
  const datos = {
    clientSites: [{ id: 1, client_id: 7, name: "Central", address: null, city: "Lima", status: "active" }],
    clientContacts: [{ id: 1, client_id: 7, name: "Recepción", is_primary: false }],
    clientServices: [{ id: 1, client_id: 7, service_id: 5, starts_at: "2026-01-01", ends_at: null }],
    services: [{ id: 5, title: "Soporte" }, { id: 6, title: "Copias" }],
  };
  for (const [vista, valor] of [["sites", "Central"], ["contacts", "Recepción"]]) {
    assert.match(render({ vista, datos }).html, new RegExp(`value="${valor}"[\\s\\S]*Guardar[\\s\\S]*Eliminar`));
    const lectura = render({ vista, datos, role: "collaborator" }).html;
    assert.match(lectura, new RegExp(`readOnly=""[^>]*value="${valor}"`));
    assert.doesNotMatch(lectura, /Guardar|Eliminar|Nuev[ao] /);
  }
  const { html } = render({ vista: "services", datos });
  assert.match(html, /Soporte[\s\S]*type="date"[^>]*value="2026-01-01"/);
  assert.match(html, /Agregar Copias/);
  assert.doesNotMatch(html, /Agregar Soporte/);
});

test("Lo guardado queda en la caché común y lo escrito a medias solo en la pantalla", async () => {
  const { QueryClient } = require("@tanstack/react-query");
  const cliente = new QueryClient();
  const clave = ["clients", 7, "sites"];
  let borrador = {};
  const { useEditableRows: abrirFilas } = load(ficha + "use-editable-rows.ts", {
    react: { useState: () => [borrador, (cambio) => { borrador = cambio(borrador); }] },
    "@tanstack/react-query": { useQueryClient: () => cliente },
  });
  const filas = () => abrirFilas(clave, cliente.getQueryData(clave) ?? []);
  const nombres = () => filas().rows.map((r) => r.name);
  cliente.setQueryData(clave, [{ id: 1, name: "Central" }, { id: 2, name: "Norte" }]);

  filas().edit(1, { name: "A medias" });
  filas().edit(2, { name: "Sur" });
  assert.deepEqual(nombres(), ["A medias", "Sur"]);
  assert.equal(cliente.getQueryData(clave)[1].name, "Norte", "sin guardar no cambia la caché");

  await filas().updated({ id: 2, name: "Sur" });
  await filas().added({ id: 3, name: "Nueva" });
  assert.deepEqual(nombres(), ["A medias", "Sur", "Nueva"], "guardar una fila no pierde lo escrito en otra");
  borrador = {}; // Se sale de la ficha y se vuelve.
  assert.deepEqual(nombres(), ["Central", "Sur", "Nueva"]);
  await filas().removed(1);
  assert.deepEqual(nombres(), ["Sur", "Nueva"]);
  cliente.clear();
});

test("Contactos: se ven cargo, correo, teléfono y quién es el principal, que va primero", () => {
  const datos = { clientContacts: [
    { id: 1, client_id: 7, name: "Recepción", role: null, email: null, phone: null, is_primary: false },
    { id: 2, client_id: 7, name: "Ana Pérez", role: "Gerente de TI", email: "ana@example.com", phone: "999 111 222", is_primary: true },
  ] };
  const { html } = render({ vista: "contacts", datos });
  for (const columna of ["Nombre", "Cargo", "Correo", "Teléfono", "Contacto principal"]) assert.match(html, new RegExp(`<span>${columna}</span>`));
  assert.ok(html.indexOf('value="Ana Pérez"') < html.indexOf('value="Recepción"'), "el principal va primero");
  assert.match(html, /aria-label="Cargo de Ana Pérez"[^>]*value="Gerente de TI"/);
  assert.match(html, /aria-label="Contacto principal de Ana Pérez" checked=""/);
  assert.match(html, /Principal<\/span>/);
  assert.doesNotMatch(html, /aria-label="Contacto principal de Recepción" checked/);
  // Ningún formulario de alta abierto hasta pulsar el botón.
  assert.doesNotMatch(html, /Guardar contacto/);
});
