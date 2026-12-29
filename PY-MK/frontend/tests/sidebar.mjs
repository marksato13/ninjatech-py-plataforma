import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import { estados } from "./soporte/estados.mjs";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { QueryClient } = require("@tanstack/react-query");
const ts = require("typescript");
const h = React.createElement;

function load(file, fixtures = {}, browser = {}) {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  });
  const exports = {};
  const compile = compileFunction(outputText, ["require", "exports", "window", "document"]);
  compile((name) => fixtures[name] ?? estados[name] ?? require(name), exports, browser.window, browser.document);
  return exports;
}

const modes = load("lib/modo.ts");
const access = load("lib/role-utils.ts");
const staff = [
  "", "/mis-tareas", "/mis-ordenes", "/leads", "/clients", "/soluciones", "/services", "/contenidos", "/work-requests", "/cobros",
  "/ideas", "/projects", "/work-orders", "/work-windows", "/support-tickets",
  "/panel-dev", "/sistemas", "/despliegues", "/ninja-dev",
  "/security-reviews", "/audits", "/risks", "/vulnerabilities", "/devices", "/catalog-devices", "/netdoctor", "/architecture",
  "/sgsi", "/compliance", "/integrations", "/hardening", "/soc-report",
  "/collaborators", "/formacion", "/users", "/applications", "/reports", "/audit", "/settings",
].map((suffix) => "/dashboard" + suffix);

function panel({
  role = "admin", menuRole = role, paths = staff, blocked = [], families = ["sec", "dev"],
  mode = "todo", path = "/dashboard", collapsed = false, error = false, pending = false,
  disabled = [], options = [], selector, id = 17, count = 4, countStatus = "success",
  navigation = {}, placeholder = false,
} = {}) {
  const calls = [];
  const countKeys = [];
  const menu = { role: menuRole, staff: paths, blocked, families, ...navigation };
  const config = { superficies: { staff: { opciones: options, audiencias: ["admin", "super_admin"] } } };
  const fixtures = {
    "@/lib/auth": { getStoredUser: () => ({ role, id }) },
    "@/lib/role-utils": access,
    "@/lib/modo": { ...modes, useModo: () => mode },
    "@/lib/capsulas": { rutaDisponible: (href) => !disabled.includes(href) },
    "@/lib/api": {},
    "@/lib/alerts": {},
    "next/image": () => null,
    "next/link": (props) => h("a", props),
    "next/navigation": { usePathname: () => path, useRouter: () => ({}), useSearchParams: () => new URLSearchParams("tab=validar") },
    "@tanstack/react-query": {
      useMutation: () => ({}),
      useQueryClient: () => ({}),
      useQuery: ({ queryKey, enabled }) => {
        const [prefix, group] = queryKey;
        if (prefix === "approvals") {
          if (enabled !== false) {
            calls.push("pending");
            countKeys.push(queryKey);
          }
          // Una consulta deshabilitada o fallida puede devolver el total anterior.
          return { data: { pending: count }, isSuccess: countStatus === "success" || countStatus === "refresh",
            isError: countStatus === "error", isFetching: countStatus === "refresh", refetch: () => {} };
        }
        const key = group === "config" ? "config" : prefix;
        if (enabled !== false) calls.push(key);
        return { data: { nav: menu, config }[key], isSuccess: !error && !pending, isError: error, isPlaceholderData: placeholder };
      },
    },
    "./app-header": { AppHeader: ({ title, home, actions, section, children }) => h("header", { "data-home": section }, home + " / " + title, actions, children) },
    "./alerts-widget": { NotificationCenter: () => null },
    "./user-menu": { UserMenu: ({ settings }) => settings ? h("span", null, "Ajustes visibles") : null },
    "./selector-modo": selector ?? { SelectorModo: () => null },
    "./buscador": { Buscador: () => null },
  };
  fixtures["@/lib/query-keys"] = load("lib/query-keys.ts", fixtures);
  fixtures["@/lib/secciones"] = load("lib/secciones.ts", fixtures);
  fixtures["@/lib/hooks/use-pending-approvals"] = load("lib/hooks/use-pending-approvals.ts", fixtures);
  const { Sidebar } = load("components/dashboard/sidebar.tsx", fixtures);
  const html = renderToStaticMarkup(h(Sidebar, { isCollapsed: collapsed }));
  return {
    html, calls, countKeys,
    training() {
      const modules = ["matriz-equipo", "mi-nivel", "mis-skills", "niveles-equipo", "rutas-estudio", "tecnologias"];
      const Page = load("app/(admin)/dashboard/formacion/page.tsx", {
        ...fixtures,
        ...Object.fromEntries(modules.map(name => ["@/components/formacion/" + name, {}])),
        "@/lib/hooks/use-mi-acceso": { useMiAcceso: () => ({ tienePermiso: () => true, nivelDeRuta: () => "write" }) },
        "@/components/formacion/mis-certificaciones": { MisCertificaciones: () => "Certificaciones propias" },
        "@/components/formacion/validar": { Validar: () => "Bandeja de validación" },
      }).default;
      return renderToStaticMarkup(h(Page));
    },
    hrefs: [...html.matchAll(/href="([^"]*)"/g)].map((item) => item[1]),
    tabs() {
      const { PestanasSeccion } = load("components/dashboard/pestanas-seccion.tsx", fixtures);
      const markup = renderToStaticMarkup(h(PestanasSeccion));
      return { markup, hrefs: [...markup.matchAll(/href="([^"]*)"/g)].map((item) => item[1]) };
    },
    topbar() {
      const { Topbar } = load("components/dashboard/topbar.tsx", fixtures);
      return renderToStaticMarkup(h(Topbar, { user: { role }, expanded: !collapsed }));
    },
    settings() {
      const Page = load("app/(admin)/dashboard/settings/menus/page.tsx", fixtures).default;
      return renderToStaticMarkup(h(Page));
    },
  };
}

// Lo que nace fuera del menú: el super admin puede volver a mostrarlo desde Menús por rol.
const hidden = ["vulnerabilities", "catalog-devices", "netdoctor", "architecture", "integrations", "hardening", "soc-report"]
  .map((suffix) => "/dashboard/" + suffix);

test("La gerencia ve 20 opciones y llega a cada pantalla por el menú o por sus pestañas", () => {
  const daily = [...staff, "/dashboard/oficina"].filter((path) => !hidden.includes(path));
  const { html, hrefs, calls } = panel({ role: "super_admin", paths: daily });
  assert.deepEqual(hrefs.map((path) => path.replace("/dashboard", "")), [
    "", "/mis-tareas", "/leads", "/clients", "/work-requests", "/cobros", "/services",
    "/projects", "/work-orders", "/work-windows", "/support-tickets", "/sistemas",
    "/audits", "/risks", "/devices", "/collaborators", "/formacion", "/applications", "/reports", "/settings",
  ]);
  const reachable = hrefs.flatMap((path) => [path, ...panel({ role: "super_admin", paths: daily, path }).tabs().hrefs]);
  assert.deepEqual([...new Set(reachable)].sort(), daily.filter((path) => !path.endsWith("/mis-ordenes")).sort());
  const sections = [...html.matchAll(/class="sidebar-group-title">([^<]*)/g)].map((match) => match[1]);
  assert.deepEqual(sections, ["Inicio", "Comercial", "Proyectos y trabajo", "Ninja Dev", "Ninja Sec", "Personas", "Control"]);
  assert.match(html, /Posibles clientes.*Clientes.*Solicitudes y cotizaciones.*Cobros.*Catálogo.*Proyectos.*Auditorías.*SGSI.*Equipo.*Configuración/);
  assert.doesNotMatch(html, /Soluciones|Ideas de proyecto|Revisiones|Guía|Oficina/);
  const restored = panel({ role: "super_admin" }).hrefs;
  assert.ok(hidden.every((path) => restored.includes(path)));
  assert.match(html, /aria-label="Formación, 4 habilidades y certificaciones por validar"/);
  assert.deepEqual(calls, ["nav", "pending"]);
});

test("Formación comparte el contador con Validar y separa a dos superadministradores", () => {
  const first = panel({ role: "super_admin", collapsed: true, count: 1 });
  assert.match(first.html, /title="Formación, 1 habilidad o certificación por validar"/);
  assert.match(first.html, /class="badge badge-pending" aria-hidden="true">1<\/span>/);
  assert.match(first.training(), />Validar \(1\)</);
  assert.equal(first.countKeys.length, 2);
  assert.deepEqual(first.countKeys[0], first.countKeys[1]);
  const other = panel({ role: "super_admin", id: 18 });
  assert.notDeepEqual(first.countKeys[0], other.countKeys[0]);
});

test("El perfil, el menú y el bloqueo de Formación descartan el total incluso con caché", () => {
  for (const scenario of [
    { role: "admin" }, { role: "collaborator" }, { id: null }, { menuRole: "admin" },
    { paths: ["/dashboard"] }, { blocked: ["/dashboard/formacion"] }, { disabled: ["/dashboard/formacion"] },
    { pending: true }, { error: true },
  ]) {
    const view = panel({ role: "super_admin", ...scenario });
    const page = view.training();
    assert.doesNotMatch(view.html, /badge-pending|por validar/);
    assert.doesNotMatch(page, /Validar \(|Reintentar/);
    assert.deepEqual(view.countKeys, []);
    if (scenario.role === "admin") assert.match(page, />Validar<.*Bandeja de validación/);
    if (scenario.role === "collaborator") assert.match(page, /Certificaciones propias/);
  }
});

test("Cero, carga y error de actualización no anuncian una cifra anterior", () => {
  for (const scenario of [{ count: 0 }, { count: -1 }, { countStatus: "pending" }, { countStatus: "refresh" }, { countStatus: "error" }]) {
    const view = panel({ role: "super_admin", ...scenario });
    assert.doesNotMatch(view.html, /badge-pending|por validar/);
    const page = view.training();
    assert.match(page, />Validar</);
    assert.equal(page.includes("Reintentar"), scenario.countStatus === "error");
  }
});

test("Aprobar o rechazar habilidades y certificaciones invalida la clave que observa Formación", () => {
  const client = new QueryClient();
  const [key] = panel({ role: "super_admin" }).countKeys;
  const decisions = [];
  const { Validar } = load("components/formacion/validar.tsx", {
    "./use-batch-approval": load("components/formacion/use-batch-approval.ts", {
      "@/lib/api": {}, "@/lib/alerts": {}, "@/lib/session-expired": {},
    }),
    "@/lib/api": {}, "@/lib/alerts": { notifySuccess: () => {} },
    "@/lib/query-keys": load("lib/query-keys.ts", { "@/lib/auth": {} }),
    "@/components/ui/empty-state": { EmptyState: () => null }, "@/components/ui/marca-icono": {},
    "./credencial": {}, "./mis-skills": {}, "./formacion.module.css": {},
    "@tanstack/react-query": {
      useQueryClient: () => client, useQuery: () => ({ data: [] }),
      useMutation: ({ onSuccess }) => { decisions.push(onSuccess); return {}; },
    },
  });
  renderToStaticMarkup(h(Validar, { puedeValidar: true, puedeValidarCertificaciones: true }));
  assert.equal(decisions.length, 2);
  for (const onSuccess of decisions) {
    for (const status of ["approved", "rejected"]) {
      client.setQueryData(key, { pending: 2 });
      onSuccess({ id: 1, status });
      assert.equal(client.getQueryState(key).isInvalidated, true);
    }
  }
  client.clear();
});

test("Ocultar un hijo mantiene a sus hermanos y elimina los encabezados vacíos", () => {
  const { html, hrefs, calls } = panel({
    paths: ["/dashboard/clients", "/dashboard/leads", "/dashboard/services", "/dashboard/audit"],
    blocked: ["/dashboard/leads", "/dashboard/services"],
  });
  assert.deepEqual(hrefs, ["/dashboard/clients"]);
  assert.doesNotMatch(html, /Catálogo|Servicios|Control|certificaciones|Proyectos y trabajo/);
  assert.deepEqual(calls, ["nav"]);
  const catalog = panel({ paths: ["/dashboard/services"] });
  assert.deepEqual(catalog.hrefs, ["/dashboard/services"]);
  // Con una sola pantalla la opción lleva su nombre y no hay pestañas.
  assert.match(catalog.html, /aria-label="Servicios"/);
  assert.doesNotMatch(catalog.html, /Catálogo/);
  assert.equal(panel({ paths: ["/dashboard/services"], path: "/dashboard/services" }).tabs().markup, "");
  assert.deepEqual(panel({ role: "super_admin", blocked: ["/dashboard/formacion"] }).calls, ["nav"]);
});

test("El colaborador ve su trabajo. Los otros dos perfiles se quedan en el portal", () => {
  const { html, hrefs, topbar } = panel({ role: "collaborator" });
  assert.match(html, /Mi trabajo.*Mis tareas.*Mis órdenes/);
  assert.match(topbar(), /Mi trabajo/);
  assert.ok(hrefs.includes("/dashboard/clients"));
  assert.doesNotMatch(html, /Usuarios|Control\b|Posibles clientes|certificaciones|Órdenes de trabajo|Solicitudes y cotizaciones/);
  for (const role of ["client", "partner"]) assert.deepEqual(panel({ role }).hrefs, []);
});

test("Un menú anterior, de otra sesión o con error deja la barra sin destinos", () => {
  assert.deepEqual(panel({ menuRole: "super_admin" }).hrefs, []);
  assert.deepEqual(panel({ pending: true }).hrefs, []);
  const failed = panel({ error: true });
  assert.deepEqual(failed.hrefs, []);
  assert.match(failed.html, /Reintentar menú/);
});

test("Con un servidor anterior sin lines se conserva la clasificación por grupo, familias y cápsulas", () => {
  const paths = ["/dashboard/security-reviews", "/dashboard/panel-dev", "/dashboard/integrations", "/dashboard/projects"];
  const disabled = ["/dashboard/integrations"];
  const dev = panel({ mode: "dev", paths });
  assert.deepEqual(dev.hrefs, ["/dashboard/projects", "/dashboard/panel-dev"]);
  assert.deepEqual(panel({ families: ["dev"], paths }).hrefs, dev.hrefs);
  assert.deepEqual(panel({ paths, mode: "sec", disabled }).hrefs, ["/dashboard/projects", "/dashboard/security-reviews"]);
  assert.deepEqual(panel({ paths, families: [] }).hrefs, ["/dashboard/projects"]);
});

test("La línea de cada opción prevalece sobre su grupo y se conservan las rutas compartidas", () => {
  const client = "/dashboard/clients", service = "/dashboard/services", project = "/dashboard/projects";
  const guide = "/dashboard/ninja-dev", review = "/dashboard/security-reviews";
  const lines = { [client]: "dev", [service]: "sec", [project]: "comun", [guide]: "comun", [review]: "sec" };
  const options = { paths: Object.keys(lines), navigation: { lines } };
  const sec = panel({ ...options, mode: "sec", families: ["sec"] });
  assert.deepEqual(sec.hrefs, [service, project, review, guide]);
  const dev = panel({ ...options, mode: "dev", path: project + "/17" });
  assert.deepEqual(dev.hrefs, [client, project, guide]);
  assert.match(dev.html, /aria-current="location" href="\/dashboard\/projects"/);
  assert.doesNotMatch(dev.html, /Servicios|staff-nav-sec-tools/);
  assert.deepEqual(panel(options).hrefs, [client, service, project, review, guide]);
  assert.deepEqual(panel({ ...options, families: [] }).hrefs, [project, guide]);
});

test("En los cinco perfiles ningún modo amplía el menú, la audiencia, las familias o las cápsulas", () => {
  const home = "/dashboard", orders = home + "/mis-ordenes", leads = home + "/leads", audit = home + "/audit";
  const review = home + "/security-reviews", panelDev = home + "/panel-dev";
  const client = home + "/clients", project = home + "/projects", guide = home + "/ninja-dev";
  const paths = [home, orders, leads, audit, review, panelDev, client, project];
  const lines = { ...Object.fromEntries([...paths, guide].map(path => [path, "comun"])), [review]: "sec", [panelDev]: "dev" };
  const options = { paths, navigation: { lines }, blocked: [client], disabled: [project], families: ["dev"] };
  for (const mode of ["todo", "sec", "dev"]) {
    const tools = mode === "sec" ? [] : [panelDev];
    for (const [role, expected] of [
      ["super_admin", [home, leads, ...tools, audit]], ["admin", [home, leads, ...tools]],
      ["collaborator", [home, orders, panelDev]], ["client", []], ["partner", []],
    ]) {
      assert.deepEqual(panel({ ...options, role, mode }).hrefs, expected, role + " en " + mode);
    }
  }
});

test("Un mapa presente incompleto o inválido descarta la opción y su contador incluso en Todo", () => {
  const home = "/dashboard", training = "/dashboard/formacion";
  const options = { role: "super_admin", paths: [home, training] };
  for (const lines of [undefined, null, [], "comun", {}, Object.create({ [home]: "comun" })]) {
    const view = panel({ ...options, navigation: { lines } });
    assert.deepEqual(view.hrefs, []);
    assert.doesNotMatch(view.html, /sidebar-group-header|por validar/);
    assert.deepEqual(view.calls, ["nav"]);
  }
  for (const value of [null, "todo", "SEC", ["dev"], 1]) {
    const view = panel({ ...options, navigation: { lines: { [home]: "comun", [training]: value } } });
    assert.deepEqual(view.hrefs, [home]);
    assert.doesNotMatch(view.html, /staff-nav-team|por validar/);
    assert.deepEqual(view.calls, ["nav"]);
  }
  const navigation = { lines: { [home]: "comun", [training]: "sec" } };
  assert.deepEqual(panel({ ...options, navigation, mode: "dev" }).calls, ["nav"]);
  assert.deepEqual(panel({ ...options, navigation, mode: "sec" }).calls, ["nav", "pending"]);
  for (const extra of [{ placeholder: true }, { menuRole: "admin" }, { error: true }, { paths: null }, { blocked: null }]) {
    const view = panel({ ...options, navigation, ...extra });
    assert.deepEqual(view.hrefs, []);
    assert.deepEqual(view.calls, ["nav"]);
  }
});

test("Desde un detalle se activa solo el destino del perfil, incluso con la barra compacta", () => {
  for (const [role, path, expected, label] of [
    ["admin", "/dashboard/quotes/72", "work-requests", "Solicitudes y cotizaciones"],
    ["admin", "/dashboard/work-orders/63", "work-orders", "Órdenes de trabajo"],
    ["collaborator", "/dashboard/work-orders/63", "mis-ordenes", "Mis órdenes"],
    ["super_admin", "/dashboard/settings/menus", "settings", "Configuración"],
    ["super_admin", "/dashboard/audit", "settings", "Configuración"],
    ["admin", "/dashboard/security-reviews/9", "audits", "Auditorías"],
  ]) {
    const { html } = panel({ role, path, collapsed: true });
    const links = [...html.matchAll(/<a [^>]*aria-current="location"[^>]*>/g)];
    assert.equal(links.length, 1);
    assert.ok(links[0][0].includes(`href="/dashboard/${expected}"`));
    assert.ok(links[0][0].includes(`aria-label="${label}"`));
    assert.ok(links[0][0].includes(`title="${label}"`));
  }
  assert.doesNotMatch(panel({ path: "/dashboard/projects-extra" }).html, /aria-current=/);
  assert.match(panel({ path: "/dashboard/settings/menus" }).html, /aria-expanded="true" aria-controls="staff-nav-control"/);
  assert.match(panel({ path: "/dashboard/work-windows" }).topbar(), /Inicio \/ Agenda de trabajo/);
  assert.match(panel({ path: "/dashboard/work-requests" }).topbar(), /Solicitudes y cotizaciones/);
});

test("Las pestañas marcan la pantalla abierta y respetan rol, bloqueo, línea y cápsula", () => {
  const reviews = panel({ path: "/dashboard/security-reviews" }).tabs();
  assert.deepEqual(reviews.hrefs, ["/dashboard/audits", "/dashboard/security-reviews"]);
  assert.match(reviews.markup, /aria-label="Secciones de Auditorías"/);
  assert.equal((reviews.markup.match(/aria-current="page"/g) ?? []).length, 1);
  assert.match(reviews.markup, /aria-current="page"[^>]*>Revisiones</);
  const guides = { path: "/dashboard/formacion" };
  assert.deepEqual(panel({ ...guides, mode: "sec" }).tabs().hrefs, ["/dashboard/formacion", "/dashboard/sgsi"]);
  assert.deepEqual(panel({ ...guides, families: ["dev"] }).tabs().hrefs, ["/dashboard/formacion", "/dashboard/ninja-dev"]);
  assert.equal(panel({ path: "/dashboard/settings" }).tabs().markup, "", "el registro es solo del super admin");
  assert.equal(panel({ role: "collaborator", path: "/dashboard/projects" }).tabs().markup, "");
  for (const extra of [{ blocked: ["/dashboard/audits"] }, { disabled: ["/dashboard/audits"] }, { pending: true },
    { error: true }, { path: "/dashboard/security-reviews/9" }, { path: "/dashboard/clients" }])
    assert.equal(panel({ path: "/dashboard/security-reviews", ...extra }).tabs().markup, "");
});

test("El editor reúne grupos intercalados sin fusionar los controles por rol", () => {
  const options = [
    ["Comercial", "Servicios", "services"], ["Equipo", "Usuarios", "users"], ["Comercial", "Clientes", "clients"],
  ].map(([grupo, etiqueta, suffix]) => ({
    grupo, etiqueta, clave: "/dashboard/" + suffix, capsula: null, permitidas: ["admin", "super_admin"],
    obligatoria_para: [], visible: { admin: false, super_admin: true },
  }));
  const html = panel({ role: "super_admin", options }).settings();
  assert.equal((html.match(/>Comercial</g) ?? []).length, 1);
  assert.equal((html.match(/type="checkbox"/g) ?? []).length, 6);
  assert.match(html, /Servicios para Admin.*Clientes para Admin.*Usuarios para Admin/);
});

// Comparte el almacén de una pestaña entre varios perfiles sin leer el del equipo.
function modeSession({ blocked = false } = {}) {
  const saved = new Map([["ninjatech_modo", "sec"]]);
  const browser = {
    window: {
      localStorage: {
        getItem(key) {
          if (blocked) throw new Error("Almacenamiento restringido");
          return saved.get(key);
        },
        setItem(key, value) {
          if (blocked) throw new Error("Almacenamiento restringido");
          saved.set(key, value);
        },
      },
    },
    document: { documentElement: { dataset: {} } },
  };
  let unmount;
  const store = load("lib/modo.ts", {
    react: { useSyncExternalStore: (_subscribe, current) => current() },
  }, browser);
  const selector = load("components/dashboard/selector-modo.tsx", {
    "@/lib/modo": store,
    "@/components/theme/themes": load("components/theme/themes.ts", {}, browser),
    "./selector-modo.module.css": {},
    react: { ...React, useEffect: (mount) => { unmount = mount(); } },
  });
  function enter(options) {
    unmount?.();
    unmount = undefined;
    return panel({ ...options, selector }).topbar();
  }
  const lines = load("lib/lineas.ts", { "@/lib/modo": store });
  const filters = load("lib/dashboard-filters.ts", { "@/lib/modo": store, "@/lib/lineas": lines });
  return { store, lines, filters, enter, saved };
}

// Simula los cambios de modo y la limpieza del efecto al retirar el selector.
function themeSession({ blocked = false } = {}) {
  const saved = new Map();
  const root = { dataset: {}, style: {} };
  const themes = load("components/theme/themes.ts", {}, {
    document: { documentElement: root },
    window: { localStorage: {
      setItem(key, value) {
        if (blocked) throw new Error("Almacenamiento restringido");
        saved.set(key, value);
      },
    } },
  });
  let mode, restore;
  const { SelectorModo } = load("components/dashboard/selector-modo.tsx", {
    "@/components/theme/themes": themes,
    "@/lib/modo": { ...modes, useModo: () => mode },
    "./selector-modo.module.css": {},
    react: { ...React, useLayoutEffect: (mount) => { restore = mount(); } },
  });
  function show(next) {
    restore?.();
    restore = undefined;
    mode = next;
    if (mode) renderToStaticMarkup(h(SelectorModo));
    return root.dataset.theme;
  }
  return { show, root, saved, ...themes };
}

test("Sec y Dev activan su tema sin reemplazar la elección personal al volver a Todo o retirar el selector", () => {
  const { show, root, saved, applyTheme, THEME_KEY } = themeSession();
  applyTheme("light", true);
  assert.equal(show("sec"), "ninja-sec");
  assert.equal(root.style.colorScheme, "dark");
  assert.equal(show("dev"), "ninja-dev");
  assert.equal(saved.get(THEME_KEY), "light");
  assert.equal(show("todo"), "light");
  assert.equal(root.style.colorScheme, "light");
  assert.equal(show("sec"), "ninja-sec");
  assert.equal(show(null), "light");
  applyTheme("medianoche", true);
  assert.equal(show("dev"), "medianoche");
  assert.equal(show("sec"), "medianoche");
  assert.equal(saved.get(THEME_KEY), "medianoche");
});

test("Sin almacenamiento se conserva el tema del sistema o el último elegido a mano en el panel", () => {
  const { show, applyTheme, saved } = themeSession({ blocked: true });
  assert.equal(show("dev"), "ninja-dev");
  assert.equal(show("todo"), "dark");
  applyTheme("light", false);
  assert.equal(show("sec"), "ninja-sec");
  assert.equal(show(null), "light");
  show("dev");
  applyTheme("medianoche", true);
  assert.equal(show("sec"), "medianoche");
  assert.equal(show("dev"), "medianoche");
  assert.equal(show("todo"), "medianoche");
  assert.equal(saved.size, 0);
});

test("La preferencia Sec se suspende para el carnalito, sin ocultar su proyecto Dev ni perder el filtro explícito", () => {
  const { store, lines, filters, enter, saved } = modeSession();
  const project = { line_id: 5, line_family: "dev" };
  assert.equal(store.useModo(), "todo");
  assert.match(enter({ role: "admin" }), /Modo del panel/);
  assert.equal(store.useModo(), "sec");
  assert.equal(lines.proyectoEnModo(project, new Map(), store.useModo()), false);
  assert.doesNotMatch(enter({ role: "collaborator", families: ["dev"] }), /Modo del panel/);
  assert.equal(store.useModo(), "todo");
  assert.equal(lines.proyectoEnModo(project, new Map(), store.useModo()), true);
  assert.equal(filters.listMode(store.useModo(), "dev"), "dev");
  assert.equal(filters.listUrl("/dashboard/projects", "line=dev&status=ongoing", "line", ""), "/dashboard/projects?status=ongoing");
  assert.equal(saved.get("ninjatech_modo"), "sec");
  enter({ role: "admin" });
  assert.equal(store.useModo(), "sec");
});

test("Sin selector por rol, línea única o menú pendiente e incoherente, el modo efectivo es Todo", () => {
  const { enter, store, saved } = modeSession();
  enter({ role: "super_admin" });
  store.setModo("dev");
  assert.equal(saved.get("ninjatech_modo"), "dev");
  for (const options of [
    { role: "collaborator" }, { role: "client" }, { role: "partner" },
    { families: ["sec"] }, { families: ["dev"] }, { families: [] },
    { pending: true }, { error: true }, { menuRole: "super_admin" },
  ]) {
    assert.doesNotMatch(enter(options), /Modo del panel/);
    assert.equal(store.useModo(), "todo");
  }
  assert.match(enter({ role: "super_admin" }), /Modo del panel/);
  assert.equal(store.useModo(), "dev");
});

test("Si el almacenamiento está restringido se conserva en memoria la elección de administración", () => {
  const { enter, store } = modeSession({ blocked: true });
  enter({ role: "admin" });
  assert.equal(store.useModo(), "todo");
  store.setModo("dev");
  assert.equal(store.useModo(), "dev");
  enter({ role: "collaborator" });
  assert.equal(store.useModo(), "todo");
  enter({ role: "admin" });
  assert.equal(store.useModo(), "dev");
});

test("Inicio, Reportes y Configuración respetan la línea y los bloqueos también en la cabecera", () => {
  const lines = Object.fromEntries(staff.map(path => [path, "sec"]));
  const options = { path: "/dashboard/projects", navigation: { lines } };
  const allowed = panel({ ...options, mode: "sec" }).topbar();
  const links = [/data-home="\/dashboard"/, /href="\/dashboard\/reports"/, /Ajustes visibles/];
  for (const link of links) {
    assert.match(allowed, link);
    assert.doesNotMatch(panel({ ...options, mode: "dev" }).topbar(), link);
    assert.doesNotMatch(panel({ ...options, blocked: staff }).topbar(), link);
    assert.doesNotMatch(panel({ ...options, placeholder: true }).topbar(), link);
    assert.doesNotMatch(panel({ ...options, disabled: staff }).topbar(), link);
  }
});

test("Encargos de auditoría respeta el acceso de Ninja Sec y tiene una cabecera propia", () => {
  const path = "/dashboard/audits";
  for (const role of ["super_admin", "admin", "collaborator"]) {
    const page = panel({ role, path });
    assert.equal(page.hrefs.filter((href) => href === path).length, 1);
    assert.match(page.topbar(), /Encargos de auditoría/);
  }
  assert.equal(panel({ paths: staff.filter((item) => item !== path) }).hrefs.includes(path), false);
  assert.equal(panel({ blocked: [path] }).hrefs.includes(path), false);
  assert.equal(panel({ mode: "dev" }).hrefs.includes(path), false);
});

test("Controles SGSI respeta el acceso de Ninja Sec y tiene una cabecera propia", () => {
  const path = "/dashboard/compliance", risks = "/dashboard/risks";
  for (const role of ["super_admin", "admin", "collaborator"]) {
    const page = panel({ role, path });
    assert.equal(page.tabs().hrefs.filter((href) => href === path).length, 1);
    assert.match(page.topbar(), /Controles SGSI/);
  }
  assert.equal(panel({ path: risks, paths: staff.filter((item) => item !== path) }).tabs().hrefs.includes(path), false);
  assert.equal(panel({ path: risks, blocked: [path] }).tabs().hrefs.includes(path), false);
  assert.equal(panel({ path: risks, mode: "dev" }).tabs().hrefs.includes(path), false);
});

test("Arquitectura empresarial respeta el acceso de Ninja Sec y tiene una cabecera propia", () => {
  const path = "/dashboard/architecture";
  for (const role of ["super_admin", "admin", "collaborator"]) {
    const page = panel({ role, path });
    assert.equal(page.hrefs.filter((href) => href === path).length, 1);
    assert.match(page.topbar(), /Arquitectura empresarial/);
  }
  assert.equal(panel({ paths: staff.filter((item) => item !== path) }).hrefs.includes(path), false);
  assert.equal(panel({ blocked: [path] }).hrefs.includes(path), false);
  assert.equal(panel({ mode: "dev" }).hrefs.includes(path), false);
});
