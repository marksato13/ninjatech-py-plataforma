import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { estados } from "./soporte/estados.mjs";

const require = createRequire(import.meta.url);
const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");

function load(file, fixtures) {
  const { outputText } = ts.transpileModule(readFileSync(new URL("../src/" + file, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, (name) => fixtures[name] ?? estados[name] ?? require(name));
  return exports;
}

const project = { id: 47, name: "Leyenda 7", status: "planning", line_name: "Desarrollo", admin_summary: "Juego" };
const member = { id: 1, user_id: 7, project_id: project.id, user_name: "Andrea", role_in_project: "Responsable" };
const person = { id: 8, full_name: "Beatriz", is_active: true, role_code: "collaborator" };
const users = [
  person, { ...person, id: 7, full_name: "Ya asignada" },
  { ...person, id: 9, full_name: "Inactiva", is_active: false },
  { ...person, id: 10, full_name: "Cliente", role_code: "client" },
];
const viewer = { id: 7, role: "admin" };
const auth = { getStoredUser: () => viewer, isAdminRole: (role) => role === "admin" || role === "super_admin" };
const { QK } = load("lib/query-keys.ts", { "@/lib/auth": auth });
const all = ["project-members", "all", viewer.id];
const team = QK.projectMembers(project.id);
const never = () => assert.fail("Las pruebas de presentación solo deben leer la caché");
const hidden = () => null;
const fixtures = {
  "@/lib/auth": auth, "@/lib/query-keys": { QK }, "@/lib/alerts": {},
  "@/lib/api": { getAllProjectMembers: never, getMisLineas: never, getProjectSummaries: never, getUsers: never, getProjectMembers: never },
  "@/lib/api/projects": { getProject: never },
  "@/lib/lineas": { lineaDeProyecto: () => "dev", mapaDeAreas: () => ({}), proyectoEnModo: () => true },
  "@/lib/hooks/use-dashboard-list": { useDashboardList: () => ({ status: "all", mode: "todo", canReadProjects: true }) },
  "@/lib/hooks/use-mi-acceso": { useMiAcceso: () => ({ nivelDeRuta: () => "write" }) },
  "@/lib/modo": {}, "@/lib/dashboard-filters": {}, "@/lib/labels": { getProjectStatusLabel: () => "Planificación" },
  "@/lib/role-utils": { getStatusBadgeClass: () => "" },
  "@/components/dashboard/chip-linea": { AvisoModo: hidden },
  "@/components/ui/avatar": { Avatar: ({ name }) => React.createElement("span", null, name) },
  "@/components/ui/empty-state": { EmptyState: ({ title }) => title },
  "@/components/ui/modal": { Modal: hidden }, "@/components/forms/project-form": {},
  "@/components/proyectos/editar-proyecto": {}, "./tarjeta-proyecto.module.css": {},
  "./equipos-reutilizables": { EquiposReutilizables: () => "Gestión de equipos" },
  "next/link": "a", "next/image": "img",
};
const folder = "components/proyectos/";
const helper = load(folder + "project-team.tsx", fixtures);
const card = load(folder + "tarjeta-proyecto.tsx", fixtures);
const editor = load(folder + "equipo-proyecto.tsx", {
  ...fixtures, "./tarjeta-proyecto": card, "./project-team": helper,
});
// El listado está en piezas (D-12): cada una se carga con las mismas piezas falsas.
const listFixtures = {
  ...fixtures, "@/components/proyectos/tarjeta-proyecto": card,
  "@/components/proyectos/equipo-proyecto": editor, "@/components/proyectos/project-team": helper,
  "@/components/ordenes/estado-detalle": { clasificarFallo: () => "conexion" }, "./listado.module.css": {},
  "next/navigation": { useRouter: () => ({ replace() {} }), usePathname: () => "/dashboard/projects", useSearchParams: () => new URLSearchParams() },
};
const listFolder = folder + "listado/";
listFixtures["./datos"] = load(listFolder + "datos.ts", listFixtures);
for (const piece of ["alta", "filtros", "listado", "resumenes", "ventana"]) {
  listFixtures["@/components/proyectos/listado/" + piece] = load(listFolder + piece + ".tsx", listFixtures);
}
listFixtures["@/components/proyectos/listado/datos"] = listFixtures["./datos"];
const ProjectList = load("app/(admin)/dashboard/projects/page.tsx", listFixtures).default;

function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { refetchOnMount: false, retryOnMount: false, retry: false } },
  });
  const projects = (items) => client.setQueryData(QK.projectsPage(), { projects: items });
  projects([project]);
  client.setQueryData(QK.misLineas(), []);
  const render = (component, props) => renderToStaticMarkup(React.createElement(QueryClientProvider, { client },
    React.createElement(component, props)));
  const fail = (queryKey) => assert.rejects(client.fetchQuery({
    queryKey, queryFn: async () => { throw new Error("Detalle privado del servidor"); },
  }), /Detalle privado/);
  return {
    client, projects, fail, list: () => render(ProjectList),
    edit: (manage = true) => render(editor.EquipoProyecto, { proyectoId: project.id, canManageTeam: manage }),
  };
}

test("Leyenda 7 conserva la tarjeta durante la carga y el error, sin inventar un equipo vacío", async () => {
  const { client, list, fail } = setup();
  const pending = list();
  assert.match(pending, /Cargando los equipos/);
  assert.match(pending, /Leyenda 7.*Solo equipo.*Fechas por completar/s);
  assert.doesNotMatch(pending, /Sin equipo asignado/);
  await fail(all);
  assert.match(list(), /Error al cargar los equipos.*Reintentar.*Leyenda 7/s);
  assert.doesNotMatch(list(), /Sin equipo asignado|Detalle privado/);
  client.setQueryData(all, [member, { ...member, project_id: 48, user_name: "Otro proyecto" }]);
  assert.match(list(), /Andrea.*1 persona/);
  assert.doesNotMatch(list(), /Otro proyecto/);
  await fail(all);
  assert.doesNotMatch(list(), /Andrea|1 persona|Sin equipo asignado|Detalle privado/);
  client.setQueryData(all, []);
  assert.match(list(), /Sin equipo asignado/);
  assert.doesNotMatch(list(), /Error al cargar|Reintentar/);
});

test("las fechas no cambian de día, el usuario sin nombre sigue asignado y el resumen no abre el detalle", () => {
  const { client, projects, list } = setup();
  client.setQueryData(all, [{ ...member, user_name: null }]);
  projects([{ ...project, start_date: "2026-12-16" }]);
  assert.match(list(), /16\/12\/2026 a fin por completar.*1 persona/s);
  projects([{ ...project, start_date: "2026-12-16", end_date: "2027-01-01" }]);
  assert.match(list(), /16\/12\/2026 a 01\/01\/2027/);
  assert.equal(helper.memberLabel({ ...member, user_name: " " }), "Usuario #7");
  projects([]);
  client.setQueryData(QK.projectSummaries(viewer.id), [{ name: project.name, summary: "Juego" }]);
  assert.match(list(), /Solo resumen.*Leyenda 7.*Juego/s);
  assert.doesNotMatch(list(), /\/dashboard\/projects\/47|1 persona|Equipo de Leyenda 7|Andrea/);
});

test("la asignación espera ambas consultas y descarta miembros, usuarios inactivos y clientes", async () => {
  const { client, edit, fail } = setup();
  client.setQueryData(QK.users(), users);
  assert.match(edit(), /Cargando el equipo/);
  assert.doesNotMatch(edit(), /Beatriz|Asignar|nadie asignado/);
  client.setQueryData(team, [member]);
  assert.match(edit(), /Andrea.*Responsable.*Beatriz/s);
  assert.doesNotMatch(edit(), /Ya asignada|Inactiva|Cliente/);
  await fail(QK.users());
  assert.match(edit(), /Andrea.*Error al cargar las personas.*Reintentar/s);
  assert.doesNotMatch(edit(), /Beatriz|Asignar|Gestión de equipos|Detalle privado/);
  client.setQueryData(QK.users(), users.slice(1));
  assert.match(edit(), /No hay más personas disponibles/);
  await fail(team);
  assert.match(edit(), /Error al cargar el equipo.*Reintentar/);
  assert.doesNotMatch(edit(), /Andrea|nadie asignado|Detalle privado|Gestión de equipos/);
  client.setQueryData(team, []);
  assert.match(edit(), /Todavía no hay nadie asignado/);
});

test("sin gestión no se usa la caché y al asignar solo se invalidan el listado y el equipo afectado", async () => {
  const { client, edit } = setup();
  const other = QK.projectMembers(48);
  for (const key of [team, other, all]) client.setQueryData(key, [member]);
  client.setQueryData(QK.users(), users);
  assert.equal(edit(false), "");
  await helper.refreshProjectTeam(client, project.id);
  for (const key of [team, all]) assert.equal(client.getQueryState(key).isInvalidated, true);
  for (const key of [other, QK.users()]) assert.equal(client.getQueryState(key).isInvalidated, false);
});
