// D-12: el listado de proyectos. Fija lo que ya hacía (tarjetas, vista Kanban, alta y la
// ventana de cada proyecto) para separarlo en piezas, y comprueba que los filtros viven en
// la dirección y que un fallo de carga se puede reintentar.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { montar } from "./soporte/pantalla.mjs";

const require = createRequire(import.meta.url);
const React = require("react");
const PAGINA = "app/(admin)/dashboard/projects/page.tsx";
const corte = () => new TypeError("Failed to fetch");

const proyecto = (id, extra = {}) => ({ id, name: `Proyecto ${id}`, status: "active", client_id: 5, project_type_id: null, area_id: null, ...extra });

function preparar({ buscar = "", rol = "super_admin", fallan = {}, api = {} } = {}) {
  const rutas = [];
  const fixtures = {
    "next/navigation": {
      useSearchParams: () => new URLSearchParams(buscar),
      useRouter: () => ({ push: (r) => rutas.push(r), replace: (r) => rutas.push(r) }),
      usePathname: () => "/dashboard/projects",
    },
    "next/image": { __esModule: true, default: (props) => React.createElement("img", { alt: props.alt }) },
    "@/lib/auth": { getStoredUser: () => ({ id: 1, role: rol }) },
    "@/lib/alerts": { notifyError() {}, notifySuccess() {}, confirmDelete: async () => true },
    "@/lib/hooks/use-dashboard-list": {
      useDashboardList: (_views, fallback) => ({
        mode: "todo", localLine: false, status: fallback, setStatus() {}, clearLine() {},
        accessPending: false, canReadProjects: true, canReadClients: true, canReadServices: true,
      }),
    },
    "@/lib/hooks/use-mi-acceso": { useMiAcceso: () => ({ nivelDeRuta: () => "write" }) },
  };
  return montar(PAGINA, {
    api: {
      getProjects: [proyecto(1, { project_type_id: 3 }), proyecto(2, { status: "paused" })],
      getClients: [{ id: 5, company_name: "Ferretería Sol" }],
      getAreas: [], getProjectTypes: [{ id: 3, name: "Desarrollo web" }], getServices: [], getProducts: [],
      getProjectSummaries: [], getAllProjectMembers: [], getMisLineas: [],
      updateProject: proyecto(1), deleteProject: null,
      ...api,
    },
    reales: ["app/(admin)/dashboard/projects", "components/proyectos/listado", "components/ordenes/estado-detalle", "components/proyectos/tarjeta-proyecto", "lib/dashboard-filters", "lib/lineas", "lib/modo", "lib/labels", "lib/role-utils"],
    fixtures,
    fallan,
  }).then((p) => ({ ...p, rutas }));
}

test("el listado muestra cada proyecto con su cliente", async () => {
  const { render } = await preparar();
  const html = render();
  assert.match(html, /Proyecto 1/);
  assert.match(html, /Proyecto 2/);
  assert.match(html, /Ferretería Sol/);
  assert.match(html, /2 proyectos/);
});

test("la vista Kanban reparte los proyectos por estado", async () => {
  const p = await preparar({ buscar: "vista=kanban" });
  const html = p.render();
  assert.match(html, /Tablero de proyectos/);
  assert.match(html, /Activos.*Proyecto 1.*En pausa.*Proyecto 2/s);
});

test("Nuevo proyecto abre el alta", async () => {
  const p = await preparar();
  const html = await p.press("Nuevo proyecto");
  assert.match(html, /<dialog[^>]*title="Nuevo proyecto"/);
});

test("ver un proyecto abre su ventana con el enlace a la ficha", async () => {
  const p = await preparar();
  const html = await p.press("Ver Proyecto 1");
  assert.match(html, /<dialog[^>]*title="Proyecto 1"/);
});

test("un colaborador no ve el alta", async () => {
  const { buttons } = await preparar({ rol: "collaborator" });
  assert.ok(!buttons.has("Nuevo proyecto"));
});

test("los filtros se leen de la dirección y se escriben en ella", async () => {
  const p = await preparar({ buscar: "status=active&tipo=3" });
  let html = p.render();
  assert.match(html, /Proyecto 1/);
  assert.doesNotMatch(html, /Proyecto 2/);
  assert.match(html, /1 proyecto</);
  p.type("Cliente", "5");
  assert.equal(p.rutas.at(-1), "/dashboard/projects?status=active&tipo=3&cliente=5");
  p.type("Tipo", "all");
  assert.equal(p.rutas.at(-1), "/dashboard/projects?status=active");
  await p.press("Vista Kanban");
  assert.equal(p.rutas.at(-1), "/dashboard/projects?status=active&tipo=3&vista=kanban");
});

test("sin coincidencias se pueden quitar los filtros", async () => {
  const p = await preparar({ buscar: "tipo=99&line=dev" });
  const html = p.render();
  assert.match(html, /Ningún proyecto coincide con los filtros/);
  await p.press("Quitar filtros");
  assert.equal(p.rutas.at(-1), "/dashboard/projects?line=dev");
});

test("cada filtro tiene su etiqueta visible", async () => {
  const p = await preparar();
  for (const nombre of ["Estado", "Tipo", "Cliente", "Área"]) assert.ok(p.fields.has(nombre), `falta «${nombre}»`);
});

test("si falla la carga, se avisa sin mostrar cero proyectos y se puede reintentar", async () => {
  const p = await preparar({ fallan: { getProjects: corte() } });
  let html = await p.refresh();
  assert.match(html, /No se pudieron cargar los proyectos/);
  assert.doesNotMatch(html, /Aún no hay proyectos|0 proyectos/);
  p.failures.delete("getProjects");
  await p.press("Reintentar");
  html = await p.refresh();
  assert.match(html, /Proyecto 1/);
});

test("sin permiso no se ofrece reintentar", async () => {
  const { ApiError } = await import("./soporte/pantalla.mjs");
  const p = await preparar({ fallan: { getProjects: new ApiError("Sin acceso", 403) } });
  const html = await p.refresh();
  assert.match(html, /No tienes acceso al listado de proyectos/);
  assert.ok(!p.buttons.has("Reintentar"));
});
