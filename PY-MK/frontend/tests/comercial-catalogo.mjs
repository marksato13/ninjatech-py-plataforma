import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");
const element = React.createElement;

const fixtures = {
  "@/lib/api": {},
  "@/lib/session-expired": { ApiError: class ApiError extends Error {
    constructor(message, status) { super(message); this.status = status; }
  } },
  "@/lib/alerts": {},
  "@/lib/query-keys": { QK: new Proxy({}, { get: (_, name) => () => [name] }) },
  "@/components/dashboard/aviso-solo-lectura": {},
  "@/components/dashboard/chip-linea": { ChipLinea: () => null },
  "@/components/dashboard/homepage-manager": { HomepageManager: () => "Gestión de portada" },
  "@/components/dashboard/service-editor": { ServiceEditor: () => "Editor de servicio" },
  "@/components/ui/modal": { Modal: ({ isOpen, children }) => isOpen ? children : null },
  "@/components/ui/skeleton": { Skeleton: ({ label }) => label },
  "@/components/ui/empty-state": { EmptyState: ({ title }) => title },
  "@/components/ui/query-state": { ErrorState: ({ children }) => children },
  "@/components/ui/icon-container": { IconContainer: () => null },
  "@/components/ui/service-card": {
    ServiceCard: ({ service, children, onDelete }) => element("article", null, service.title, children, onDelete && "Eliminar"),
  },
  "next/link": ({ href, children }) => element("a", { href }, children),
  "next/navigation": { useRouter: () => ({}) },
};

function load(file, overrides = {}) {
  const code = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(code, {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => overrides[name] ?? fixtures[name] ?? require(name), exports);
  return exports;
}

const project = { id: 8, name: "Proyecto privado", client_id: 2, client_name: "Cliente privado", status: "active" };
const lead = { id: 9, contact_name: "Prospecto privado", status: "NEW" };
const solution = { id: 1, name: "Tienda", is_active: true, prospects: [lead], projects: [project] };
const data = {
  services: [{ id: 1, title: "Portal", active: true, area_id: 3 }, { id: 2, title: "Soporte", active: true }],
  serviceRequests: [
    { id: 11, requester_name: "Persona A", service_id: 1, status: "NEW", line_id: 3, message: "Detalle A" },
    { id: 12, requester_name: "Persona B", service_id: 2, status: "REVIEW", line_id: 4 },
    { id: 13, requester_name: "Persona C", service_id: 1, status: "CLOSED", line_id: 3, project_id: 8 },
  ],
  areas: [
    { id: 3, name: "Desarrollo", is_active: true, business_line: "dev" },
    { id: 4, name: "Seguridad", is_active: true, business_line: "sec" },
    { id: 5, name: "Compartida", is_active: true },
    { id: 6, name: "Inactiva", is_active: false },
  ],
  navMe: { role: "admin", families: ["dev"] },
  misLineas: [{ id: 3, family: "dev" }, { id: 4, family: "sec" }],
  solutions: [solution], projects: [project], clients: [{ id: 2, company_name: "Cliente privado" }], leads: [lead],
};

let search, calls, failure;
fixtures["next/navigation"].useSearchParams = () => new URLSearchParams(search);
fixtures["@tanstack/react-query"] = {
  useQuery({ queryKey: [name], enabled = true }) {
    if (enabled) calls.push(name);
    // Incluye respuestas almacenadas aun con la consulta desactivada o fallida.
    return { data: data[name] ?? [], isError: name === failure, isSuccess: name !== failure };
  },
  useQueryClient: () => ({}),
  useMutation: () => ({}),
};
for (const path of ["components/ui/button.tsx", "components/ui/date-label.tsx", "lib/modo.ts", "lib/lineas.ts", "lib/dashboard-filters.ts"]) {
  fixtures["@/" + path.split(".")[0]] = load(path);
}
const { commercialScope } = load("components/commercial/access.tsx");
let scope;
fixtures["@/components/commercial/access"] = { useCommercialAccess: () => scope };
const dialogs = load("components/soluciones/dialogos.tsx");
fixtures["@/components/soluciones/dialogos"] = dialogs;
fixtures["./package-diagram.module.css"] = {};
const PIEZAS = ["ofertas.ts", "package-diagram.tsx", "biblioteca-ofertas.tsx", "datos.ts", "areas.tsx", "armar-paquete.tsx", "nuevo-servicio.tsx", "convertir.tsx", "solicitudes.tsx", "capacidades.tsx", "catalogo.tsx"];
/** Carga la pantalla con sus piezas reales; `propio` da a cada archivo sus sustitutos. */
function serviceScreen(propio = () => ({})) {
  const piezas = {};
  for (const file of PIEZAS) {
    const pieza = load(`components/servicios/${file}`, { ...piezas, ...propio(file) });
    piezas[`@/components/servicios/${file.split(".")[0]}`] = pieza;
    piezas[`./${file.split(".")[0]}`] = pieza;
  }
  return load("app/(admin)/dashboard/services/page.tsx", { ...piezas, ...propio("page") }).default;
}
test("Fundador prepara altas y vínculos explícitos con sus cantidades y vigencias", () => {
  const { OFERTAS } = load("components/servicios/ofertas.ts");
  const { prepararPartes } = load("components/servicios/armar-paquete.tsx", {
    "./ofertas": { OFERTAS }, "./datos": load("components/servicios/datos.ts"),
  });
  const parts = OFERTAS.find((o) => o.title === "Paquete Fundador").parts;
  const services = [{ id: 17, area_id: 3, line_id: 3, slug: "dominio-com", title: "Dominio .com" },
    { id: 18, area_id: 3, line_id: 3, slug: "otro", offer_type: "package" }];
  const empty = prepararPartes(parts, [], {}, "");
  assert.equal(empty.length, 7);
  assert.equal(empty[1].payload.duration_months, 12);
  assert.equal(empty[2].payload.duration_months, 12);
  assert.equal(empty[3].payload.quantity, 5);
  assert.ok(empty[3].payload.new_service.tools.includes("DKIM"));
  assert.ok(prepararPartes(parts, services, {}, "3")[1].error);
  const linked = prepararPartes(parts, services, { 1: 17 }, "3");
  assert.equal(linked[1].payload.service_id, 17);
  assert.equal(linked[1].payload.new_service, undefined);
  assert.equal(linked[2].options.length, 0);
  assert.ok(prepararPartes(parts, services, { 1: 17 }, "4")[1].error);
  for (const offer of OFERTAS.filter((o) => o.parts)) {
    const rows = prepararPartes(offer.parts, [], {}, "");
    assert.equal(new Set(rows.map((r) => r.payload.new_service.slug)).size, offer.parts.length);
    if (offer.trainingGoal) assert.ok(rows.some((r) => r.payload.new_service.training_goal));
  }
});

const pages = {
  services: serviceScreen(),
  solutions: load("app/(admin)/dashboard/soluciones/page.tsx").default,
  link: dialogs.DialogoElegir,
};

function render(page, modules, query = "", role = "admin", error = "") {
  search = query;
  failure = error;
  calls = [];
  const staff = ["services", "projects", "clients", "leads", "soluciones"].map((part) => `/dashboard/${part}`);
  scope = commercialScope({ role, id: 1 }, { role, staff, blocked: [] }, { role, modules, capabilities: [] });
  return renderToStaticMarkup(element(pages[page], { solucion: solution }));
}

test("Servicios reserva la creación a escritura y la portada y el borrado a superadministración", () => {
  const reader = render("services", { services: "read" });
  assert.match(reader, /Portal/);
  assert.doesNotMatch(reader, /Biblioteca de ofertas|Nuevo servicio|Gestión de portada|Eliminar/);
  const editor = render("services", { services: "write" });
  assert.match(editor, /Nuevo servicio/);
  assert.match(editor, /Biblioteca de ofertas/);
  assert.doesNotMatch(editor, /Gestión de portada|Eliminar/);
  const owner = render("services", {}, "", "super_admin");
  assert.match(owner, /Gestión de portada/);
  assert.match(owner, /Eliminar/);
});

test("El indicador y la alerta de Inicio conservan línea y solicitud, sin abrir destinos restringidos", () => {
  const reader = { services: "read" };
  const html = render("services", reader, "status=all&line=dev");
  assert.match(html, /Persona A/);
  assert.match(html, /Persona C/);
  assert.doesNotMatch(html, /Persona B|Revisar|Convertir en proyecto|Cerrar|dashboard\/projects/);
  assert.deepEqual(calls, ["services", "misLineas", "serviceRequests"]);
  const one = render("services", reader, "status=all&line=dev&request=11");
  assert.match(one, /Detalle A/);
  assert.doesNotMatch(one, /Persona B|Persona C/);
  const failed = render("services", reader, "status=all&line=dev", "admin", "misLineas");
  assert.match(failed, /No se pudieron cargar/);
  assert.doesNotMatch(failed, /Persona/);
});

test("Convertir exige escritura en proyectos, lectura de clientes, servicio con área y solicitud abierta", () => {
  const all = { services: "write", projects: "write", clients: "read" };
  const newRequest = render("services", all, "status=NEW&service=1");
  assert.match(newRequest, /Convertir en proyecto/);
  assert.match(newRequest, /Revisar/);
  assert.doesNotMatch(newRequest, /Persona B|Persona C/);
  for (const restrictions of [{ projects: "read" }, { clients: "none" }, { services: "read" }]) {
    assert.doesNotMatch(render("services", { ...all, ...restrictions }, "status=NEW"), /Convertir en proyecto/);
    assert.ok(!calls.includes("clients") && !calls.includes("projectTypes"));
  }
  const incomplete = render("services", all, "status=REVIEW");
  assert.match(incomplete, /Asignar área/);
  assert.doesNotMatch(incomplete, /Convertir en proyecto/);
  const closed = render("services", all, "status=CLOSED");
  assert.match(closed, /dashboard\/projects\/8/);
  assert.doesNotMatch(closed, /Convertir en proyecto|Cerrar/);
});

test("Soluciones omite vínculos, datos y controles sin acceso a los módulos relacionados", () => {
  const html = render("solutions", { solutions: "read" });
  assert.match(html, /Tienda/);
  assert.doesNotMatch(html, /Nueva solución|Editar|Relacionar|Registrar posible|Por empresa|privado|dashboard\/projects/);
  assert.deepEqual(calls, ["solutions"]);
  const editor = { solutions: "write", projects: "read", leads: "read" };
  const links = render("solutions", editor);
  assert.match(links, /Relacionar/);
  assert.match(links, /dashboard\/projects\/8/);
  assert.doesNotMatch(links, /Registrar posible cliente|Cliente privado/);
  assert.match(render("solutions", { ...editor, leads: "write" }), /Registrar posible cliente/);
  assert.match(render("solutions", { ...editor, clients: "read" }), /Por empresa/);
});

test("Relacionar proyectos no pide ni muestra clientes bloqueados aunque estén en caché", () => {
  const editor = { solutions: "write", projects: "read", leads: "read" };
  assert.doesNotMatch(render("link", editor), /Cliente privado/);
  assert.deepEqual(calls, ["projects", "leads"]);
  assert.match(render("link", { ...editor, clients: "read" }), /Cliente privado/);
  assert.ok(calls.includes("clients"));
});

// Conserva los estados y captura los controles reales del formulario entre renders
// de servidor. Las solicitudes y la caché del catálogo se simulan en memoria.
function areaForm(query = "", conflict = "", { services: own = data.services } = {}) {
  const requests = [];
  const services = [...own];
  const invalidations = [];
  const errors = [];
  const state = new Map();
  const index = new Map();
  const controls = new Map();
  const runtime = require("react/jsx-runtime");
  const wrap = (render) => (type, props, key) => {
    if (props.onClick) {
      const text = React.Children.toArray(props.children).filter((child) => typeof child === "string").join("").trim();
      controls.set(props["aria-label"] ?? text, props.onClick);
    }
    if (props.onChange && (type === "select" && props.required !== undefined || props.maxLength === 120 || props.maxLength === 160)) {
      controls.set(type, (value) => props.onChange({ target: { value } }));
    }
    return render(type, props, key);
  };
  const request = async (path, options) => {
    const body = JSON.parse(options.body);
    requests.push([path, options.method, body]);
    if (conflict) {
      if (conflict.startsWith("El servicio ya")) services[1] = { ...services[1], area_id: 5 };
      throw new fixtures["@/lib/session-expired"].ApiError(conflict, 409);
    }
    return options.method === "PATCH" ? { ...services[1], ...body } : { ...body, id: 3 };
  };
  const api = load("lib/api/services.ts", { "./client": { request } });
  const queries = fixtures["@tanstack/react-query"];
  const Page = serviceScreen((file) => ({
    react: { ...React, useState(initial) {
      const n = index.get(file) ?? 0;
      index.set(file, n + 1);
      const key = `${file}:${n}`;
      if (!state.has(key)) state.set(key, typeof initial === "function" ? initial() : initial);
      return [state.get(key), (v) => { state.set(key, typeof v === "function" ? v(state.get(key)) : v); }];
    } },
    "react/jsx-runtime": { ...runtime, jsx: wrap(runtime.jsx), jsxs: wrap(runtime.jsxs) },
    "@/lib/api": api,
    "@/lib/alerts": { notifySuccess() {}, notifyError(title, detail) { errors.push([title, detail]); } },
    "@tanstack/react-query": {
      ...queries,
      useQuery(q) {
        const result = { ...queries.useQuery(q), refetch() {} };
        return q.queryKey[0] === "services" ? { ...result, data: services } : result;
      },
      useQueryClient: () => ({
        setQueryData([key], update) {
          assert.equal(key, "services");
          services.splice(0, services.length, ...update(services));
        },
        invalidateQueries({ queryKey }) { invalidations.push(queryKey[0]); },
      }),
    },
  }));
  render("services", { services: "write", clients: "read", projects: "write" }, query);
  function draw() {
    index.clear();
    controls.clear();
    return renderToStaticMarkup(element(Page));
  }
  draw();
  return { draw, controls, requests, invalidations, errors };
}

test("Un editor asigna el área una vez desde la bandeja y puede convertir sin recargar", async () => {
  assert.doesNotMatch(render("services", { services: "read" }, "request=12"), /Asignar área/);
  assert.doesNotMatch(render("services", { services: "read" }), /Asignar área/);
  const { draw, controls, requests, invalidations } = areaForm("request=12");
  controls.get("Asignar área a Soporte")();
  const modal = draw();
  assert.match(modal, /Compartida/);
  assert.match(modal, /Desarrollo/);
  assert.doesNotMatch(modal, /Seguridad|Inactiva/);
  controls.get("select")("4");
  draw();
  await controls.get("Guardar área")();
  assert.equal(requests.length, 0);
  controls.get("select")("5");
  draw();
  await controls.get("Guardar área")();
  assert.deepEqual(requests, [["/services/2/area", "PATCH", { area_id: 5 }]]);
  assert.ok(invalidations.includes("serviceRequests"));
  const after = draw();
  assert.match(after, /Convertir en proyecto/);
  assert.doesNotMatch(after, /Asignar área/);
});

test("Alta de servicio con área activa o sin área, respetando el contrato de la API", async () => {
  for (const id of ["3", ""]) {
    const { draw, controls, requests } = areaForm();
    controls.get("Nuevo servicio")();
    assert.match(draw(), /Asignar después/);
    controls.get("input")("Asesoría");
    controls.get("select")(id);
    draw();
    await controls.get("Crear servicio")();
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0].slice(0, 2), ["/services/", "POST"]);
    assert.equal(requests[0][2].area_id, id ? 3 : null);
    assert.equal(requests[0][2].slug, "asesoria");
    assert.match(draw(), /Asesoría/);
  }
});

test("Una asignación concurrente refresca el catálogo en vez de sobrescribir el área", async () => {
  const message = "El servicio ya tiene un área. Actualiza el catálogo.";
  const { draw, controls, errors, invalidations } = areaForm("", message);
  controls.get("Asignar área a Soporte")();
  draw();
  controls.get("select")("3");
  draw();
  await controls.get("Guardar área")();
  assert.deepEqual(errors, [["No se pudo asignar el área", message]]);
  assert.ok(invalidations.includes("services"));
  assert.doesNotMatch(draw(), /Guardar área/);
});

test("Un conflicto de línea conserva el formulario y muestra el motivo para corregir la selección", async () => {
  const message = "La línea del servicio y el área no coinciden";
  const { draw, controls, errors } = areaForm("request=12", message);
  controls.get("Asignar área a Soporte")();
  draw();
  controls.get("select")("3");
  draw();
  await controls.get("Guardar área")();
  assert.deepEqual(errors, [["No se pudo asignar el área", message]]);
  assert.match(draw(), /Guardar área/);
});

test("Cerrar el alta conserva lo escrito y un nombre repetido explica el motivo", async () => {
  const message = "Ya existe un servicio con ese nombre. Usa otro.";
  const { draw, controls, errors, requests } = areaForm("", message);
  controls.get("Nuevo servicio")();
  draw();
  controls.get("input")("Portal");
  draw();
  controls.get("Cancelar")();
  assert.doesNotMatch(draw(), /Crear servicio/);
  controls.get("Nuevo servicio")();
  assert.match(draw(), /value="Portal"/);
  await controls.get("Crear servicio")();
  assert.equal(requests.length, 1);
  assert.deepEqual(errors, [["No se pudo crear el servicio", message]]);
  assert.match(draw(), /value="Portal"/);
});

test("Un nombre sin letras ni números no se envía y lo dice junto al campo", async () => {
  const { draw, controls, requests } = areaForm();
  controls.get("Nuevo servicio")();
  draw();
  controls.get("input")("¡¡¡!!!");
  assert.match(draw(), /al menos dos letras o números/);
  await controls.get("Crear servicio")();
  assert.equal(requests.length, 0);
});

test("Solo se reabre una solicitud cerrada que no llegó a ser proyecto", () => {
  const all = { services: "write", projects: "write", clients: "read" };
  assert.doesNotMatch(render("services", all, "status=CLOSED"), /Reabrir/);
  const row = data.serviceRequests[1];
  data.serviceRequests[1] = { ...row, status: "CLOSED" };
  try {
    const html = render("services", all, "status=CLOSED");
    assert.match(html, /Persona B/);
    assert.match(html, /Reabrir/);
    assert.doesNotMatch(render("services", { services: "read" }, "status=CLOSED"), /Reabrir/);
  } finally { data.serviceRequests[1] = row; }
});

test("Un corte al actualizar conserva las solicitudes y lo avisa", () => {
  const html = render("services", { services: "read" }, "status=all", "admin", "serviceRequests");
  assert.match(html, /Persona A/);
  assert.match(html, /No se pudo actualizar/);
});

test("El formulario de conversión nombra sus campos y pide el cliente si llegó del sitio público", () => {
  const { draw, controls } = areaForm("request=11");
  controls.get("Convertir en proyecto")();
  const html = draw();
  for (const label of ["Tipo de proyecto \\*", "Cliente \\*", "Nombre del proyecto"]) assert.match(html, new RegExp(`<label[^>]*>${label}`));
  assert.match(html, /Cliente privado/);
});
