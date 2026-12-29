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
const element = React.createElement;
const fixtures = {
  "@/lib/api": {},
  "@/lib/alerts": {},
  "@/lib/capsulas": { capsulaActiva: () => false, rutaDisponible: () => trainingEnabled },
  "@/lib/hooks/use-pending-approvals": { TRAINING_PATH: "/dashboard/formacion" },
  "@/components/dashboard/aviso-solo-lectura": {},
  "@/components/dashboard/chip-linea": { AvisoModo: () => null },
  "@/components/ordenes/descargar-cotizacion": { DescargarCotizacion: () => "Descargar PDF" },
  "@/components/ordenes/piezas": { Insignia: () => null, DatosDeOrden: () => "Datos de la orden", Historial: () => null },
  "@/components/ordenes/ordenes.module.css": {},
  "@/components/ninja-dev/etiquetas": { mensajeError: () => "Error" },
  "@/components/horas/anotar-horas": { AnotarHoras: ({ nombre }) => `Horas de ${nombre}` },
  "@/components/ordenes/work-order-projects": { WorkOrderProjects: ({ canEdit }) => canEdit ? "Editar vínculos" : "Proyectos vinculados" },
  "@/components/ordenes/valoracion": { ValorarOrden: () => null, OpinionClientes: () => "Opinión de los clientes" },
  "@/components/ui/modal": { Modal: () => null },
  "@/lib/hooks/use-alerts-socket": { useAlertsSocket: () => "fallback" },
  "@/lib/query-keys": { QK: new Proxy({}, { get: (_, key) => (...args) => [key, ...args] }) },
  "./inicio.module.css": {},
  "./ordenes.module.css": {},
  "./embudo": {},
  "./formato": { haceCuanto: () => "hoy" },
  "@/lib/labels": {},
  "next/link": ({ href, children }) => element("a", { href }, children),
  "next/navigation": {
    useRouter: () => ({}),
    useParams: () => ({ id: "8" }),
    useSearchParams: () => new URLSearchParams("status=pending_assignment&technician=9&line=dev"),
  },
};

function load(path, extra = {}) {
  const source = readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: path, compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => extra[name] ?? fixtures[name] ?? estados[name] ?? require(name), exports);
  return exports;
}

let data, calls, failure, mode, trainingEnabled;
fixtures["@tanstack/react-query"] = {
  useQueryClient: () => ({}),
  useMutation: () => ({}),
  useQuery({ queryKey: [name], enabled = true }) {
    if (enabled) calls.push(name);
    // La caché contiene datos incluso cuando falla la consulta o está deshabilitada.
    return { data: data[name] ?? [], isSuccess: failure !== name, isError: failure === name,
      error: failure === name ? new Error("Sin lectura") : null };
  },
};
const dashboard = "components/dashboard/";
fixtures["./dashboard-widgets"] = load(dashboard + "dashboard-widgets.tsx");
const admin = "app/(admin)/dashboard/";
fixtures["@/lib/modo"] = { ...load("lib/modo.ts"), useModo: () => mode };
fixtures["@/lib/lineas"] = load("lib/lineas.ts");
fixtures["@/lib/dashboard-filters"] = load("lib/dashboard-filters.ts");
fixtures["@/components/commercial/access"] = load("components/commercial/access.tsx");
const policy = load(dashboard + "inicio/gestion.ts");
fixtures["./gestion"] = fixtures["./inicio/gestion"] = policy;
const workAccess = load(dashboard + "inicio/use-work-access.ts");
fixtures["@/components/dashboard/inicio/use-work-access"] = fixtures["./inicio/use-work-access"] = workAccess;
const { Atencion } = load(dashboard + "inicio/atencion.tsx");
const { useManagement } = load(dashboard + "inicio/use-management.ts");
fixtures["@/components/ordenes/etiquetas"] = fixtures["./etiquetas"] = load("components/ordenes/etiquetas.ts");
fixtures["@/components/ordenes/asignar-orden"] = load("components/ordenes/asignar-orden.tsx");
fixtures["@/components/ordenes/estado-detalle"] = load("components/ordenes/estado-detalle.tsx", {
  "@/lib/session-expired": load("lib/session-expired.ts", { "@/lib/auth": { clearSession() {} } }),
});
const List = load(admin + "work-orders/page.tsx").default;
const Detail = load(admin + "work-orders/[id]/page.tsx").default;
const Technician = load(admin + "mis-ordenes/page.tsx").default;
const { AlertsWidget, NotificationCenter } = load(dashboard + "alerts-widget.tsx", {
  react: { ...React, useState: () => [true, () => {}] },
});
const quote = { type: "quote_expiring", entity_id: 5, entity_type: "quote", severity: "warning", message: "COT vence hoy", line_id: 21 };
const order = { type: "order_unassigned", entity_id: 8, entity_type: "work_order", severity: "warning", message: "OT pendiente", line_id: 22 };
const certification = {
  type: "certification_expiring", entity_id: 55, entity_type: "user_certification", line_id: null,
  severity: "warning", message: "Redes vence en 5 días.", created_at: "2026-12-14T05:00:00Z",
};
const work = { id: 8, number: "OT8", title: "Revisión local", status: "pending_assignment", line_id: 21 };
const full = { quotes: "write", "work-orders": "write", users: "read", projects: "write" };
function setup({ role = "admin", modules = full, blocked = [], error, line = "todo", extra = {} } = {}) {
  calls = [];
  failure = error;
  mode = line;
  trainingEnabled = true;
  const staff = ["", "/work-orders", "/work-requests", "/projects", "/users", "/mis-ordenes"].map((part) => "/dashboard" + part);
  data = {
    me: { id: 9, role },
    navMe: { role, staff, blocked, families: ["dev", "sec"] },
    myAccess: { role, modules, menus: { "/dashboard/mis-ordenes": modules["work-orders"] } },
    alerts: [quote, order],
    misLineas: [{ id: 21, family: "dev" }, { id: 22, family: "sec" }],
    workOrder: work,
    workOrders: [work, { ...work, id: 10, title: "Orden cancelada", status: "cancelled" },
      { ...work, id: 11, title: "Otra línea", line_id: 22 }],
    ...extra,
  };
}
const markup = (page) => renderToStaticMarkup(element(page));
function attention(view) {
  return renderToStaticMarkup(element(AttentionView, { view }));
}
function AttentionView({ view }) {
  const access = policy.managementAccess(data.me.role, data.navMe, (path) => {
    if (path === "/dashboard/formacion") return data.myAccess.menus[path];
    if (path.endsWith("work-requests")) return data.myAccess.modules.quotes;
    if (path.endsWith("work-orders")) return data.myAccess.modules["work-orders"];
    return "none";
  }, mode);
  assert.ok(access.views.includes(view));
  const board = useManagement(9, access, view, mode);
  return element(Atencion, { board, mode, today: 0 });
}

test("La campana enlaza la entidad y cada vista de Inicio reutiliza su lectura sin pedir alertas ni montos", () => {
  setup();
  const html = markup(NotificationCenter);
  assert.match(html, /href="\/dashboard\/quotes\/5"/);
  assert.match(html, /href="\/dashboard\/work-orders\/8"/);
  assert.match(attention("sales"), /COT vence hoy/);
  assert.doesNotMatch(attention("sales"), /OT pendiente/);
  assert.match(attention("operations"), /OT pendiente/);
  assert.doesNotMatch(attention("operations"), /COT vence hoy/);
  assert.equal(calls.filter((key) => key === "alerts").length, 1);
  assert.ok(!calls.includes("workOrders") && !calls.includes("quotes"));
});

test("Avisos limitados por línea, permisos y módulo oculto incluso al conservar caché", () => {
  setup({ line: "dev" });
  assert.match(markup(NotificationCenter), /COT vence hoy/);
  assert.doesNotMatch(markup(NotificationCenter), /OT pendiente/);
  assert.doesNotMatch(attention("operations"), /OT pendiente/);
  setup({ modules: { quotes: "read", "work-orders": "none" } });
  assert.match(markup(NotificationCenter), /COT vence hoy/);
  assert.doesNotMatch(markup(NotificationCenter), /OT pendiente/);
  setup({ blocked: ["/dashboard/work-requests"] });
  assert.doesNotMatch(markup(NotificationCenter), /COT vence hoy/);
  setup({ error: "myAccess" });
  assert.doesNotMatch(markup(NotificationCenter), /COT vence hoy|OT pendiente|Sin alertas activas/);
  setup({ line: "dev", error: "misLineas" });
  assert.doesNotMatch(markup(NotificationCenter), /COT vence hoy|OT pendiente|Sin alertas activas/);
  assert.doesNotMatch(attention("sales"), /COT vence hoy|No hay pendientes/);
});

test("Un aviso sin línea aparece en ambas vistas y una entidad incoherente se descarta", () => {
  for (const line of ["sec", "dev"]) {
    setup({ line, extra: { alerts: [{ ...quote, line_id: null }, { ...order, entity_type: "quote" }] } });
    const html = markup(NotificationCenter);
    assert.match(html, /COT vence hoy/);
    assert.doesNotMatch(html, /OT pendiente/);
    assert.match(attention("sales"), /COT vence hoy/);
  }
});

function trainingSetup({ level = "read", hidden = false, alerts = [certification], ...options } = {}) {
  setup({ ...options, extra: { alerts } });
  if (!hidden) data.navMe.staff.push("/dashboard/formacion");
  data.myAccess.menus["/dashboard/formacion"] = level;
}

const tray = () => renderToStaticMarkup(element(AlertsWidget, { alerts: data.alerts }));

test("La campana, la bandeja e Inicio identifican la garantía vencida sin consultar de nuevo el inventario", () => {
  const warranty = {
    type: "warranty_expired", entity_type: "device", entity_id: 17, severity: "warning",
    message: "La garantía de Equipo 17 venció el 31/12/2025.", created_at: "2026-01-01T05:00:00Z",
  };
  setup({ extra: { alerts: [warranty] } });
  for (const html of [markup(NotificationCenter), tray()]) {
    assert.match(html, /Garantía de dispositivo/);
    assert.ok(html.includes(warranty.message));
    assert.match(html, /Atención/);
    assert.doesNotMatch(html, /warranty_expired|>device</);
  }
  const html = renderToStaticMarkup(element(Atencion, { board: { alerts: { data: [warranty] } }, mode, today: 0 }));
  assert.ok(html.includes(warranty.message));
  assert.match(html, /Garantía de dispositivo/);
  assert.ok(!calls.includes("devices"));
  setup({ error: "alerts", extra: { alerts: [warranty] } });
  assert.doesNotMatch(markup(NotificationCenter), /Equipo 17/);
});

test("Campana, bandeja e Inicio enlazan certificados del equipo sin telemetría ni otra consulta", () => {
  for (const role of ["admin", "super_admin"]) {
    for (const line of ["todo", "dev", "sec"]) {
      trainingSetup({ role, line });
      for (const html of [markup(NotificationCenter), tray(), attention("operations")]) {
        assert.match(html, /href="\/dashboard\/formacion\?tab=equipo"/);
        assert.match(html, /Certificación por vencer/);
        assert.match(html, /Redes vence en 5 días./);
        assert.doesNotMatch(html, /telemetría|user_certification|tab=validar/);
      }
      assert.equal(calls.filter(key => key === "alerts").length, 1);
      assert.ok(!calls.includes("misLineas") && !calls.includes("certifications"));
    }
  }
});

test("El carnalito abre Mis certificaciones y los perfiles del portal no ven los avisos internos", () => {
  trainingSetup({ role: "collaborator", level: "write" });
  for (const html of [markup(NotificationCenter), tray()]) {
    assert.match(html, /href="\/dashboard\/formacion"/);
    assert.doesNotMatch(html, /tab=equipo|tab=validar/);
  }
  for (const role of ["client", "partner"]) {
    trainingSetup({ role });
    assert.doesNotMatch(markup(NotificationCenter) + tray(), /Redes vence|formacion/);
  }
});

test("Se descartan alertas de certificación mal formadas, bloqueadas o antiguas sin acceso", () => {
  const invalid = [
    { entity_type: "quote" }, { type: "unknown" }, { entity_id: 0 }, { line_id: 3 }, { severity: "info" },
  ].map(change => ({ ...certification, ...change }));
  for (const options of [{ level: "none" }, { hidden: true }, { blocked: ["/dashboard/formacion"] }, { alerts: invalid }]) {
    trainingSetup(options);
    assert.doesNotMatch(markup(NotificationCenter) + tray() + attention("operations"), /Redes vence|formacion/);
  }
  trainingSetup();
  trainingEnabled = false;
  assert.doesNotMatch(markup(NotificationCenter) + tray() + attention("operations"), /Redes vence|formacion/);
  trainingSetup({ error: "myAccess" });
  assert.doesNotMatch(markup(NotificationCenter) + tray(), /Redes vence|formacion/);
  trainingSetup({ error: "alerts" });
  assert.doesNotMatch(markup(NotificationCenter) + attention("operations"), /Redes vence|formacion/);
});

test("Órdenes sin asignar descarta técnico y canceladas, conserva la línea y abre el detalle", () => {
  setup();
  const html = markup(List);
  assert.match(html, /1 orden sin responsable/);
  assert.match(html, /href="\/dashboard\/work-orders\/8"/);
  assert.doesNotMatch(html, /Orden cancelada|Otra línea/);
});

test("El detalle no carga datos de módulos bloqueados ni expone edición a lectura", () => {
  setup({ modules: { "work-orders": "read", users: "read" } });
  const html = markup(Detail);
  assert.match(html, /Datos de la orden/);
  assert.doesNotMatch(html, /Asignar|Cancelar orden|Editar vínculos|Proyectos vinculados/);
  assert.ok(!calls.includes("users"));
  setup({ modules: { "work-orders": "write", users: "none" } });
  assert.doesNotMatch(markup(Detail), /Asignar/);
  assert.ok(!calls.includes("users"));
  setup({ blocked: ["/dashboard/work-orders"] });
  assert.doesNotMatch(markup(Detail), /Datos de la orden/);
  assert.ok(!calls.includes("workOrder"));
  setup();
  assert.match(markup(Detail), /Asignar/);
  assert.ok(calls.includes("users"));
});

test("Técnico, cliente y aliado no ven avisos internos aunque los módulos estén mal asignados", () => {
  for (const role of ["collaborator", "client", "partner"]) {
    setup({ role });
    assert.doesNotMatch(markup(NotificationCenter), /COT vence hoy|OT pendiente/);
    assert.doesNotMatch(markup(Detail), /Datos de la orden|Asignar|Cancelar/);
  }
});

test("El técnico consulta solo su orden y conserva las transiciones de Mis órdenes", () => {
  for (const [status, actions] of [["assigned", ["Iniciar"]], ["in_progress", ["Pausar", "Terminar"]], ["on_hold", ["Reanudar"]]]) {
    const mine = { ...work, assigned_to: 9, status };
    setup({ role: "collaborator", extra: { workOrder: mine, workOrders: [mine] } });
    const detail = markup(Detail);
    assert.match(detail, /Datos de la orden/);
    assert.doesNotMatch(detail, /Cancelar orden|Editar vínculos|Reasignar/);
    const html = markup(Technician);
    for (const action of actions) assert.ok(html.includes(action), action);
  }
});
