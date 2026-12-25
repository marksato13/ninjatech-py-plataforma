import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const query = require("@tanstack/react-query");
const forms = require("react-hook-form");
const route = "app/(admin)/dashboard/audits/";

function load(file, fixtures = {}, createElement = React.createElement) {
  const source = readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
      jsx: ts.JsxEmit.React, jsxFactory: "createElement",
    },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports", "createElement", "React"])(
    name => fixtures[name] ?? require(name), exports, createElement, React);
  return exports;
}

const { QK } = load("lib/query-keys.ts", { "@/lib/auth": { getStoredUser: () => ({ id: 11 }) } });
const api = load("lib/api/audits.ts", { "./client": {} });
const model = load(route + "model.ts", { "@/lib/api/audits": api });
const { auditSchema, filterAudits, initialFilters } = model;
const ui = {
  "./button": load("components/ui/button.tsx"),
  "./icon-container": load("components/ui/icon-container.tsx"),
};
const shared = {
  "@/components/ninja-dev/etiquetas": load("components/ninja-dev/etiquetas.ts"),
  "@/components/ui/button": ui["./button"],
  "@/components/ui/pagination": load("components/ui/pagination.tsx", ui),
  "@/components/ui/skeleton": load("components/ui/skeleton.tsx"),
  "@/components/ui/empty-state": load("components/ui/empty-state.tsx", ui),
  "@/components/ui/modal": load("components/ui/modal.tsx"),
  "@/lib/alerts": {},
  "@/lib/api": {
    getMe: () => assert.fail("El perfil está en caché"),
    getClients: () => assert.fail("Los clientes están en caché"),
    getUsers: () => assert.fail("El equipo está en caché"),
  },
  "@/lib/api/audits": api,
  "@/lib/query-keys": { QK },
  "./model": model,
  "./audit-dialog": {},
  "./audit-edit-dialog": {},
  "./audits.module.css": {},
};

const draft = {
  client_id: "8", title: " Gestión de accesos ", objective: " Verificar controles ", scope: " Altas y bajas ",
  framework: "cobit_2019", audit_type: "internal", lead_auditor_id: "11",
  planned_start: "2026-12-01", planned_end: "2026-12-15",
};
const payload = {
  ...draft, client_id: 8, title: "Gestión de accesos", objective: "Verificar controles",
  scope: "Altas y bajas", lead_auditor_id: 11,
};
const audit = {
  ...payload, id: 3, code: "AUD-2026-003", client_name: "Cliente de prueba", lead_auditor_name: "José Pérez", status: "planned",
};
const other = {
  ...audit, id: 4, code: "AUD-2026-004", client_name: "Otra empresa", client_id: 9,
  lead_auditor_id: 12, lead_auditor_name: "Rosa Díaz", status: "closed", framework: "iso_19011",
};

test("convierte el alta al contrato, normaliza los textos y acepta fechas en blanco o un solo día", () => {
  assert.deepEqual(auditSchema.parse(draft), payload);
  assert.deepEqual(auditSchema.parse({ ...draft, planned_start: "", planned_end: "", objective: " ", scope: "" }),
    { ...payload, planned_start: null, planned_end: null, objective: null, scope: null });
  assert.ok(auditSchema.safeParse({ ...draft, planned_end: draft.planned_start }).success);
});

test("rechaza títulos vacíos o largos, opciones extrañas, fechas imposibles e intervalos invertidos", () => {
  for (const patch of [{ title: "  " }, { title: "x".repeat(201) }, { client_id: "" }, { lead_auditor_id: "0" },
    { framework: "cobit" }, { audit_type: "other" }, { planned_start: "2026-11-31" }, { planned_end: "2026-11-30" }]) {
    const result = auditSchema.safeParse({ ...draft, ...patch });
    assert.equal(result.success, false);
    assert.deepEqual(result.error.issues[0].path, Object.keys(patch));
  }
});

test("combina cliente, marco, estado y búsqueda por código, título o auditor sin tildes", () => {
  const find = filters => filterAudits([audit, other], { ...initialFilters, ...filters });
  assert.deepEqual(find({ search: " gestion " }), [audit, other]);
  assert.deepEqual(find({ search: "AUD-2026-004" }), [other]);
  assert.deepEqual(find({ search: "jose", client: "8", framework: "cobit_2019", status: "planned" }), [audit]);
  assert.deepEqual(find({ search: "jose", status: "closed" }), []);
  assert.deepEqual(find({ client: "8", framework: "iso_19011" }), []);
});

test("lista, alta y plan PDF usan las rutas de encargos del cliente compartido", async () => {
  const requests = [];
  const service = load("lib/api/audits.ts", {
    "./client": {
      request: (...args) => requests.push(args),
      downloadFile: (...args) => requests.push(args),
    },
  });
  await service.getAudits();
  await service.createAudit(payload);
  await service.downloadAuditPlan(audit);
  assert.deepEqual(requests, [["/audits/"], ["/audits/", { method: "POST", body: JSON.stringify(payload) }],
    ["/audits/3/plan-pdf", "plan_AUD-2026-003.pdf"]]);
});

test("el programa de trabajo usa las rutas del encargo", async () => {
  const requests = [];
  const service = load("lib/api/audits.ts", { "./client": { request: (...args) => requests.push(args) } });
  await service.getCobitObjectives();
  await service.getAuditProgram(3);
  await service.addProgramItem(3, { objective_code: "APO13", procedure: "Revisar la política vigente" });
  await service.updateProgramItem(3, 9, { result: "effective" });
  await service.removeProgramItem(3, 9);
  assert.deepEqual(requests, [
    ["/audits/cobit-objectives"],
    ["/audits/3/program"],
    ["/audits/3/program", { method: "POST", body: JSON.stringify({ objective_code: "APO13", procedure: "Revisar la política vigente" }) }],
    ["/audits/3/program/9", { method: "PATCH", body: JSON.stringify({ result: "effective" }) }],
    ["/audits/3/program/9", { method: "DELETE" }],
  ]);
});

function clientFixture() {
  return new query.QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
}

function render(client, component, props = {}) {
  return renderToStaticMarkup(React.createElement(query.QueryClientProvider, { client }, React.createElement(component, props)));
}

function page(role, level, rows = [audit, other]) {
  const client = clientFixture();
  client.setQueryData(QK.me(), { id: 11, role });
  if (rows) client.setQueryData(QK.audits(11), rows);
  const component = load(route + "page.tsx", {
    ...shared,
    "./audit-program": { AuditProgram: () => null },
    "@/lib/hooks/use-mi-acceso": {
      useMiAcceso: () => ({ cargado: true, nivelDeRuta: path => path === "/dashboard/audits" && level }),
    },
  });
  return render(client, component.default);
}

test("el alta exige gestión y escritura; el colaborador ve los encargos que le devuelve el servidor", () => {
  for (const role of ["admin", "super_admin"]) {
    const html = page(role, "write");
    assert.match(html, /Nuevo encargo/);
    assert.match(html, /AUD-2026-004/);
    assert.match(html, /Abrir el programa de trabajo de AUD-2026-004/);
    assert.doesNotMatch(page(role, "read"), /Nuevo encargo/);
  }
  // 26-P2: el servidor ya limita al colaborador a los encargos que lidera o con pruebas suyas.
  const html = page("collaborator", "write", [audit]);
  assert.match(html, /Descargar plan PDF de AUD-2026-003/);
  assert.match(html, /pruebas asignadas a ti/);
  assert.doesNotMatch(html, /Nuevo encargo|AUD-2026-004|Otra empresa/);
  for (const denied of [page("admin", "none"), page("client", "write"), page("partner", "write")]) {
    assert.match(denied, /No tienes acceso/);
    assert.doesNotMatch(denied, /Nuevo encargo|AUD-2026/);
  }
});

test("distingue la espera, la lista vacía y la ausencia de encargos propios", () => {
  assert.match(page("admin", "read", null), /Cargando encargos/);
  assert.match(page("admin", "read", []), /Aún no hay encargos/);
  assert.match(page("collaborator", "read", []), /No tienes auditorías asignadas/);
});

async function submitForm(conflict) {
  const events = [];
  const client = clientFixture();
  client.setQueryData(QK.clients(), [{ id: 8, company_name: "Cliente de prueba" }]);
  client.setQueryData(QK.users(), [
    { id: 11, is_active: true, role_code: "collaborator", full_name: "José Pérez" },
    { id: 12, is_active: false, role_code: "admin", full_name: "Cuenta inactiva" },
    { id: 13, is_active: true, role_code: "client", full_name: "Cuenta externa" },
  ]);
  class ApiError extends Error { status = 422; }
  let submit, saved;
  const { AuditDialog } = load(route + "audit-dialog.tsx", {
    ...shared,
    "@/lib/session-expired": { ApiError },
    "@/lib/api/audits": {
      createAudit: async input => {
        events.push(input);
        if (conflict) throw new ApiError("El auditor líder no puede ser responsable operativo del cliente auditado");
        return audit;
      },
    },
    "@/lib/alerts": { notifySuccess: () => events.push("éxito") },
    "@tanstack/react-query": {
      ...query,
      useMutation: options => {
        const observer = new query.MutationObserver(client, options);
        return { mutate: input => { saved = observer.mutate(input).catch(error => error); } };
      },
    },
    "react-hook-form": {
      useForm(options) {
        const form = forms.useForm({ ...options, defaultValues: draft });
        return { ...form, setError: (field, error) => events.push([field, error.message]) };
      },
    },
  }, (type, props, ...children) => {
    if (type === "form") submit = props.onSubmit;
    return React.createElement(type, props, ...children);
  });
  const html = render(client, AuditDialog, { onCreated: () => events.push("creado"), onClose: () => events.push("cerrado") });
  assert.match(html, /José Pérez/);
  assert.doesNotMatch(html, /Cuenta externa|Cuenta inactiva/);
  await submit();
  await saved;
  return events;
}

test("el formulario envía un único encargo con los datos del plan y confirma el alta", async () => {
  assert.deepEqual(await submitForm(false), [payload, "creado", "éxito"]);
});

test("ante un 422 de independencia señala al auditor y conserva abierto el formulario", async () => {
  const result = await submitForm(true);
  assert.equal(result.length, 2);
  assert.deepEqual(result[0], payload);
  assert.equal(result[1][0], "lead_auditor_id");
  assert.match(result[1][1], /independencia de ISO 19011/);
});

test("la edición del encargo valida como el alta y envía solo los campos editables", async () => {
  const { auditEditSchema } = model;
  const edit = { ...draft, status: "reporting" };
  assert.deepEqual(auditEditSchema.parse(edit), {
    title: "Gestión de accesos", objective: "Verificar controles", scope: "Altas y bajas", status: "reporting",
    lead_auditor_id: 11, planned_start: "2026-12-01", planned_end: "2026-12-15",
  });
  for (const patch of [{ title: " " }, { status: "abierta" }, { planned_end: "2026-11-30" }]) {
    assert.equal(auditEditSchema.safeParse({ ...edit, ...patch }).success, false);
  }
  const requests = [];
  const service = load("lib/api/audits.ts", { "./client": { request: (...args) => requests.push(args) } });
  await service.updateAudit(3, { status: "closed" });
  assert.deepEqual(requests, [["/audits/3", { method: "PUT", body: JSON.stringify({ status: "closed" }) }]]);
});
