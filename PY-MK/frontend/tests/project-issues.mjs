import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");

function load(file, fixtures) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, (name) => fixtures[name] ?? require(name));
  return exports;
}

const { QK } = load("../src/lib/query-keys.ts", { "@/lib/auth": {} });
const unexpectedQuery = () => assert.fail("La prueba solo debe leer la caché del usuario");
test("el Centro exige lectura de Mis tareas y reserva GitHub del equipo para gestores", () => {
  let access, manager;
  const { default: Center } = load("../src/app/(admin)/dashboard/projects/[projectId]/centro/page.tsx", {
    "next/link": { default: "a", __esModule: true },
    "next/navigation": { useParams: () => ({ projectId: "7" }), useSearchParams: () => new URLSearchParams() },
    "@/lib/hooks/use-mi-acceso": { useMiAcceso: () => ({
      nivelDeRuta: (path) => path === "/dashboard/mis-tareas" ? access : "write",
    }) },
    "@/lib/query-keys": { QK },
    "@/lib/api/requisitos": { getRequisitos: unexpectedQuery },
    "@/lib/auth": { getStoredUser: () => ({ role: manager ? "admin" : "collaborator" }) },
    "@/components/tracking/project-estimate": { ProjectEstimate: () => null },
    "@/components/tracking/hitos-de-pago": { HitosDePago: () => "Pagos del proyecto" },
    "@/components/tracking/seguimiento-vista": {
      SeguimientoVista: ({ teamSummary }) => teamSummary({ canManageTeam: manager, hasRepository: true }),
    },
    "@/components/tracking/project-issues": { ProjectIssues: () => "GitHub personal" },
    "@/components/tracking/team-project-issues": { TeamProjectIssues: () => "GitHub del equipo" },
  });
  const client = new QueryClient();
  client.setQueryData(QK.levantamiento(7), { versions: [] });
  for (access of [undefined, "none", "read", "write"]) {
    for (manager of [false, true]) {
      const html = render(client, Center);
      const canRead = access === "read" || access === "write";
      assert.match(html, /Estado de requisitos/);
      assert.equal(html.includes("Pagos del proyecto"), manager);
      assert.equal(html.includes("GitHub personal"), canRead);
      assert.equal(html.includes("GitHub del equipo"), canRead && manager);
    }
  }
});

const { ProjectIssues, ProjectIssueList, IssueGroups } = load("../src/components/tracking/project-issues.tsx", {
  "@/lib/query-keys": { QK },
  "@/lib/api": { getMe: unexpectedQuery },
  "@/lib/api/projects": { getMyGitHubTasks: unexpectedQuery },
  "@/lib/github-task-families": require("../src/lib/github-task-families.ts"),
});

function issue(repository_id, slug, number, title, extra = {}) {
  return {
    repository_id, project_id: 7, project_name: "Piloto", number, title, status: "pending",
    url: "https://github.com/" + slug + "/issues/" + number, milestone: "Entrega A", branch: null,
    subtasks_done: 0, subtasks_total: 0, parent_number: null, parent_title: null, ...extra,
  };
}

const parent = issue(1, "uno/web", 44, "Diseño", { subtasks_done: 1, subtasks_total: 2 });
const child = issue(1, "uno/web", 3, "Cabecera", {
  parent_number: 44, parent_title: "Diseño", branch: "feature/3-cabecera", status: "done",
});
const other = issue(2, "dos/web", 44, "Catálogo");
const sibling = issue(2, "dos/web", 3, "Buscador", { parent_number: 44, parent_title: "Catálogo" });
const hidden = issue(3, "tres/web", 44, "Otro proyecto", { project_id: 8, branch: "rama-oculta" });
const key = QK.myGitHubTasks(22);

function cached(issues, unavailable = 0) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnMount: false } } });
  client.setQueryData(QK.me(), { id: 22, role: "collaborator" });
  client.setQueryData(key, { issues, unavailable_repositories: unavailable });
  return client;
}

function render(client, component = ProjectIssueList, projectId = 7) {
  return renderToStaticMarkup(React.createElement(QueryClientProvider, { client },
    React.createElement(component, { projectId })));
}

function links(html) {
  return [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>/g)].map(([, href]) => href);
}

test("el panel plegado no inicia consultas de perfil ni de GitHub", () => {
  const client = new QueryClient();
  const html = render(client, ProjectIssues);
  assert.match(html, /<button\b[^>]*aria-expanded="false"/);
  assert.match(html, /Mis issues de GitHub/);
  assert.equal(client.getQueryCache().getAll().length, 0);
});

test("el proyecto filtra antes de agrupar y conserva padres repetidos y ramas por repositorio", () => {
  const client = cached([sibling, hidden, child, other, parent]);
  const html = render(client);
  assert.deepEqual(links(html), [parent.url, child.url, other.url, sibling.url]);
  assert.match(html, /Entrega A/);
  assert.match(html, /1 de 4 cerrados/);
  assert.match(html, /1 de 2 subtareas/);
  assert.match(html, /uno\/web#44/);
  assert.match(html, /dos\/web#44/);
  assert.match(html, /feature\/3-cabecera/);
  assert.doesNotMatch(html, /Otro proyecto|rama-oculta/);
  const second = render(client, ProjectIssueList, 8);
  assert.deepEqual(links(second), [hidden.url]);
  assert.doesNotMatch(second, /Cabecera|Diseño|Buscador|Catálogo|feature\/3-cabecera/);
});

test("el Centro de mando distingue los tres estados y solo cuenta los cierres del hito", () => {
  const active = { ...sibling, status: "in_progress" };
  const html = render(cached([active, other, child, parent, { ...hidden, status: "in_progress" }]));
  assert.deepEqual(links(html), [parent.url, child.url, other.url, active.url]);
  assert.match(html, /1 de 4 cerrados/);
  assert.match(html, /etiqueta.*«En curso»/);
  const [pendingRow, closedRow, , activeRow] = html.match(/<li\b[^>]*>.*?<\/li>/gs);
  assert.match(pendingRow, /badge-pending[^"]*">Pendiente<\/span>/);
  assert.match(closedRow, /badge-approved[^"]*">Cerrado<\/span>/);
  assert.match(activeRow, /badge-info[^"]*">En curso<\/span>/);
  assert.match(activeRow, /tarea-sub.*Parte de dos\/web#44 · Catálogo/s);
});

test("el Centro de mando solo aplica sangría bajo el padre del mismo repositorio e hito", () => {
  const external = { ...sibling, title: child.title, parent_title: parent.title };
  const html = render(cached([external, child, parent]));
  assert.deepEqual(links(html), [parent.url, child.url, external.url]);
  const [, localRow, externalRow] = html.match(/<li\b[^>]*>.*?<\/li>/gs);
  assert.match(localRow, /Parte de uno\/web#44 · Diseño/);
  assert.match(localRow, /\btarea-sub\b/);
  assert.match(externalRow, /Parte de dos\/web#44 · Diseño/);
  assert.doesNotMatch(externalRow, /\btarea-sub\b/);

  const separate = render(cached([parent, { ...child, milestone: "Entrega B" }]));
  assert.deepEqual(links(separate), [parent.url, child.url]);
  assert.match(separate, /Parte de uno\/web#44 · Diseño/);
  assert.doesNotMatch(separate, /\btarea-sub\b/);
});

test("una subtarea sin hito conserva el contexto del padre externo sin crearle un enlace", () => {
  const orphan = issue(2, "dos/web", 15, "Validación", {
    parent_number: 71, parent_title: "Revisión general", milestone: null,
  });
  const html = render(cached([orphan, parent]));
  assert.deepEqual(links(html), [parent.url, orphan.url]);
  assert.match(html, /Sin hito asignado/);
  assert.match(html, /Parte de dos\/web#71/);
  assert.doesNotMatch(html, /\btarea-sub\b/);
  assert.match(html, /Revisión general/);
});

test("una lectura parcial no presenta como total ni como vacío el resultado de un proyecto", () => {
  const html = render(cached([parent, hidden], 1));
  assert.deepEqual(links(html), [parent.url]);
  assert.match(html, /Lectura parcial/);
  assert.doesNotMatch(html, /\d+ de \d+ cerrados?/);
  assert.match(html, /1 de 2 subtareas/);
  const missing = render(cached([hidden], 1));
  assert.match(missing, /Sin coincidencias en los datos disponibles/);
  assert.doesNotMatch(missing, /No hay issues|0 issues|ninjatech\.json/);
  assert.deepEqual(links(missing), []);
  const empty = render(cached([hidden]));
  assert.match(empty, /No hay issues visibles para ti en este proyecto.*ninjatech\.json/);
  assert.doesNotMatch(empty, /Lectura parcial|No tienes acceso|deshabilitadas/);
});

test("si falla la actualización se ocultan los enlaces en caché hasta recuperar los datos", async () => {
  const client = cached([parent, hidden]);
  await assert.rejects(client.fetchQuery({ queryKey: key, queryFn: async () => { throw new Error("503"); } }), /503/);
  const failed = render(client);
  assert.deepEqual(links(failed), []);
  assert.match(failed, /Reintentar/);
  assert.doesNotMatch(failed, /Diseño|Otro proyecto|No hay issues/);
  client.setQueryData(key, { issues: [child], unavailable_repositories: 0 });
  assert.deepEqual(links(render(client)), [child.url]);
});

test("los roles externos no muestran asignaciones aunque hubiera una consulta anterior del mismo usuario", () => {
  const client = cached([parent, child]);
  for (const role of ["admin", "super_admin"]) {
    client.setQueryData(QK.me(), { id: 22, role });
    assert.deepEqual(links(render(client)), [parent.url, child.url]);
  }
  for (const role of ["client", "partner"]) {
    client.setQueryData(QK.me(), { id: 22, role });
    assert.equal(render(client), "");
  }
});

test("al cambiar de usuario no se reutilizan las filas de la consulta anterior", () => {
  const client = cached([parent]);
  client.setQueryData(QK.me(), { id: 23, role: "collaborator" });
  assert.deepEqual(links(render(client)), []);
  client.setQueryData(QK.myGitHubTasks(23), { issues: [child], unavailable_repositories: 0 });
  assert.deepEqual(links(render(client)), [child.url]);
});

const { ApiError } = load("../src/lib/session-expired.ts", { "@/lib/auth": {} });
const { TeamProjectIssues, TeamIssueList, filterAssignments } = load("../src/components/tracking/team-project-issues.tsx", {
  "@/lib/query-keys": { QK },
  "@/lib/api": { getMe: unexpectedQuery },
  "@/lib/api/projects": { getTeamGitHubTasks: unexpectedQuery },
  "@/lib/github-task-families": require("../src/lib/github-task-families.ts"),
  "@/lib/session-expired": { ApiError },
  "./project-issues": { IssueGroups },
});

const assigned = [
  { ...child, assignees: ["luis", "ana"] }, { ...parent, assignees: ["ana"] },
  { ...other, assignees: [], milestone: null }, { ...sibling, assignees: ["eve"], status: "in_progress" },
];
const teamKey = QK.teamGitHubTasks(7, 22);
function teamCache(role = "admin", issues = assigned, unavailable_repositories = 0) {
  const client = cached([hidden]);
  client.setQueryData(QK.me(), { id: 22, role });
  client.setQueryData(teamKey, { issues, unavailable_repositories });
  return client;
}

test("el equipo no inicia lecturas al plegarse ni expone asignaciones a colaboradores o al portal", () => {
  const client = new QueryClient();
  assert.match(render(client, TeamProjectIssues), /GitHub del equipo/);
  assert.equal(client.getQueryCache().getAll().length, 0);
  for (const role of ["collaborator", "client", "partner"]) {
    const user = teamCache(role);
    assert.equal(render(user, TeamIssueList), "");
    assert.equal(user.getQueryCache().find({ queryKey: teamKey }).options.queryFn, undefined);
  }
});

test("el equipo separa proyectos, perfiles y la consulta personal antes de construir filtros y enlaces", () => {
  for (const role of ["admin", "super_admin"]) {
    const client = teamCache(role, [...assigned, { ...hidden, assignees: ["privado"] }]);
    const html = render(client, TeamIssueList);
    assert.deepEqual(links(html), [parent.url, child.url, sibling.url, other.url]);
    assert.match(html, /@luis, @ana/);
    assert.match(html, /Sin responsable/);
    assert.match(html, /En curso/);
    assert.match(html, /4 issues visibles/);
    assert.match(html, /uno\/web#44/);
    assert.doesNotMatch(html, /privado|Otro proyecto|rama-oculta/);
    assert.doesNotMatch(render(client, ProjectIssueList), /@ana/);
    assert.deepEqual(links(render(client, TeamIssueList, 8)), []);
    client.setQueryData(QK.me(), { id: 23, role });
    assert.deepEqual(links(render(client, TeamIssueList)), []);
  }
});

test("los filtros de equipo se combinan, distinguen la falta de hito y mantienen la familia por repositorio", () => {
  const items = (extra) => filterAssignments(assigned, {
    owner: "", repository: "", status: "", milestone: "", ...extra,
  }).flatMap((group) => group.items.map((task) => task.url));
  assert.deepEqual(items({ owner: "ana" }), [parent.url, child.url]);
  assert.deepEqual(items({ owner: "luis", status: "done", milestone: "#Entrega A", repository: "1" }), [child.url]);
  assert.deepEqual(items({ owner: "ana", repository: "2" }), []);
  assert.deepEqual(items({ owner: "-", milestone: "-" }), [other.url]);
  assert.deepEqual(items({ status: "in_progress", repository: "2" }), [sibling.url]);
});

test("el equipo distingue lectura incompleta, repositorios sin acceso e historial denegado", async () => {
  const partial = render(teamCache("admin", assigned, 1), TeamIssueList);
  assert.match(partial, /Lectura parcial/);
  assert.doesNotMatch(partial, /\d+ de \d+ cerrados?/);
  const empty = render(teamCache("admin", [], 2), TeamIssueList);
  assert.match(empty, /Revisa tu cuenta/);
  assert.doesNotMatch(empty, /aún no tiene issues|0 issues/);
  for (const status of [403, 404, 503]) {
    const client = teamCache();
    await assert.rejects(client.fetchQuery({ queryKey: teamKey, queryFn: async () => {
      throw new ApiError("No disponible", status);
    } }));
    const html = render(client, TeamIssueList);
    assert.match(html, /Reintentar/);
    assert.match(html, status === 503 ? /No se pudieron consultar/ : /Revisa tus permisos/);
    assert.deepEqual(links(html), []);
    assert.doesNotMatch(html, /@ana|Cabecera/);
  }
});
