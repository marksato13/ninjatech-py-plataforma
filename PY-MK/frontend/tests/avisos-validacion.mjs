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
const h = React.createElement;
const training = "/dashboard/formacion";
const common = { severity: "info", entity_id: 14, line_id: null, created_at: "2026-12-14T05:00:00Z" };
const skill = { ...common, type: "skill_reviewed", entity_type: "user_skill", message: "Habilidad aprobada · Redes" };
const cert = { ...common, type: "certification_reviewed", entity_type: "user_certification", message: "Certificación rechazada · Datos" };
const expiry = { ...cert, type: "certification_expiring", severity: "warning", message: "Datos vence en 15 días." };

let data, calls, failure, enabled, socket, links, invalidations, tab;
const fixtures = {
  "@/lib/api": {},
  "@/lib/alerts": {},
  "@/lib/capsulas": { rutaDisponible: () => enabled },
  "@/lib/hooks/use-pending-approvals": { TRAINING_PATH: training, usePendingApprovals: () => ({ count: 0 }) },
  "@/lib/hooks/use-alerts-socket": { useAlertsSocket: () => socket },
  "@/lib/query-keys": { QK: new Proxy({}, { get: (_, name) => () => [name] }) },
  "@/lib/dashboard-filters": { lineInMode: () => () => false },
  "@/lib/modo": { useModo: () => "dev" },
  "@/components/dashboard/aviso-solo-lectura": {},
  "./dashboard-widgets": { ListRow: ({ title }) => title },
  "@tanstack/react-query": {
    useQuery({ queryKey: [key], enabled = true }) {
      if (enabled) calls.push(key);
      return { data: data[key], isSuccess: failure !== key, isError: failure === key };
    },
    useQueryClient: () => ({ invalidateQueries: (query) => invalidations.push(query) }),
    useMutation: () => ({}),
  },
  "next/link": ({ href, onClick, children }) => {
    links.push({ href, onClick });
    return h("a", { href }, children);
  },
  "next/navigation": { useSearchParams: () => tab, useRouter: () => ({}), usePathname: () => training },
};
function load(file, overrides = {}) {
  const source = readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { fileName: file, compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => overrides[name] ?? fixtures[name] ?? estados[name] ?? require(name), exports);
  return exports;
}

fixtures["@/components/commercial/access"] = load("components/commercial/access.tsx");
const policy = load("components/dashboard/inicio/gestion.ts");
fixtures["./inicio/gestion"] = fixtures["./gestion"] = policy;
fixtures["./inicio/use-work-access"] = load("components/dashboard/inicio/use-work-access.ts");
const { NotificationCenter, AlertsWidget } = load("components/dashboard/alerts-widget.tsx", {
  react: { ...React, useState: () => [true, () => {}] },
});

function bell({ role = "collaborator", level = "read", hidden = false, blocked = [], disabled = false,
  error, alerts = [skill, cert], feed = "push" } = {}) {
  calls = [];
  links = [];
  invalidations = [];
  failure = error;
  enabled = !disabled;
  socket = feed;
  data = {
    me: { id: 9, role },
    navMe: { role, staff: hidden ? [] : [training], blocked, families: ["dev"] },
    myAccess: { role, menus: { [training]: level }, modules: {} },
    alerts,
  };
  return renderToStaticMarkup(h(NotificationCenter));
}

test("La campana dirige las decisiones personales a las pestañas propias, incluso para quien valida al equipo", () => {
  for (const role of ["collaborator", "admin", "super_admin"]) {
    const html = bell({ role });
    assert.match(html, /Notificaciones, 2 activas/);
    assert.match(html, /Habilidad aprobada · Redes/);
    assert.match(html, /Certificación rechazada · Datos/);
    assert.doesNotMatch(html, /tab=validar|tab=equipo|user_skill|user_certification|Motivo/);
    assert.deepEqual(links.map(link => link.href), [training + "?tab=skills", training]);
    assert.deepEqual(calls, role === "super_admin" ? ["me", "navMe"] : ["me", "navMe", "myAccess"]);
    assert.deepEqual(invalidations, []);
    for (const link of links) link.onClick();
    assert.equal(invalidations.length, 2);
    for (const [index, resource] of ["userSkills", "certifications"].entries()) {
      const { predicate } = invalidations[index];
      const keys = [
        [resource], [resource, "mine", 9], [resource, "mine", 2], [resource, "mine", 9, "extra"],
        [resource, "matrix"], [resource, "project", 9], [resource, "team", 9], [resource, "mine"],
        ["otra"], ["otra", "mine", 9],
      ];
      assert.deepEqual(keys.filter(queryKey => predicate({ queryKey })), [[resource], [resource, "mine", 9]]);
    }
  }
});

test("Las decisiones no se mezclan con vencimientos del equipo ni pasan como telemetría de Inicio", () => {
  const alerts = [skill, { ...cert, message: "Certificación aprobada · Datos" }, expiry];
  const html = bell({ alerts, role: "admin", feed: "fallback" });
  assert.match(html, /Notificaciones, 3 activas/);
  assert.deepEqual(links.map(link => link.href), [training + "?tab=skills", training, training + "?tab=equipo"]);
  assert.equal(calls.filter(key => key === "alerts").length, 1);
  assert.ok(!calls.includes("misLineas"));
  const panel = renderToStaticMarkup(h(AlertsWidget, { alerts }));
  assert.match(panel, /Datos vence/);
  assert.doesNotMatch(panel, /Redes|Certificación aprobada/);
  const allow = { training, quotes: true, orders: true, telemetry: true };
  assert.deepEqual(alerts.filter(alert => policy.visibleNotice(alert, allow, () => true)), [expiry]);
  assert.match(bell({ alerts: [] }), /Sin alertas activas/);
});

test("La campana descarta la caché si fallan los permisos o la fuente, incluso con avisos presentes", () => {
  for (const options of [
    { role: "client" }, { role: "partner" }, { level: "none" }, { hidden: true }, { disabled: true },
    { blocked: [training] }, { blocked: ["/dashboard"] }, { error: "myAccess" }, { error: "navMe" },
    { error: "me" }, { error: "alerts" },
  ]) {
    assert.doesNotMatch(bell(options), /Redes|Datos|formacion|Notificaciones, /);
    assert.deepEqual(links, []);
  }
});

test("Las entidades incoherentes, sin identificador o con línea no generan avisos genéricos", () => {
  const alerts = [skill, cert].flatMap(item => [
    { type: "desconocido" }, { entity_type: "quote" }, { entity_id: 0 }, { entity_id: 1.5 },
    { severity: "warning" }, { line_id: 3 }, { line_id: undefined },
  ].map(change => ({ ...item, ...change })));
  alerts.push({ ...skill, entity_type: cert.entity_type }, { ...cert, entity_type: skill.entity_type });
  assert.match(bell({ alerts }), /Sin alertas activas/);
  assert.deepEqual(links, []);
});

test("Cada enlace abre la pestaña real del titular y el motivo se muestra solo dentro de Formación", () => {
  const html = bell({ role: "admin" });
  assert.doesNotMatch(html, /Documentación incompleta|Registro ajeno/);
  data.skills = [];
  data.userSkills = [
    { id: 14, user_id: 9, skill_name: "Redes", level: "3", status: "approved" },
    { id: 15, user_id: 2, skill_name: "Registro ajeno", status: "approved" },
  ];
  data.certifications = [
    { id: 14, user_id: 9, name: "Datos", effective_status: "rejected", rejection_reason: "Documentación incompleta" },
    { id: 15, user_id: 2, name: "Registro ajeno", effective_status: "approved" },
  ];
  fixtures["@/lib/auth"] = { getStoredUser: () => data.me };
  fixtures["@/lib/hooks/use-mi-acceso"] = {
    useMiAcceso: () => ({ tienePermiso: () => false, nivelDeRuta: path => data.myAccess.menus[path] }),
  };
  fixtures["@/components/ui/empty-state"] = {};
  fixtures["@/components/ui/marca-icono"] = { ConMarca: ({ nombre }) => nombre };
  fixtures["./formacion.module.css"] = {};
  fixtures["./utils"] = load("components/formacion/utils.ts");
  fixtures["./credencial"] = load("components/formacion/credencial.tsx");
  for (const name of ["mi-nivel", "niveles-equipo", "rutas-estudio", "tecnologias", "validar", "matriz-equipo"]) {
    fixtures["@/components/formacion/" + name] = {};
  }
  for (const name of ["mis-skills", "mis-certificaciones"]) {
    fixtures["@/components/formacion/" + name] = load("components/formacion/" + name + ".tsx");
  }
  const Page = load("app/(admin)/dashboard/formacion/page.tsx").default;
  const pages = links.map(({ href }) => {
    tab = new URL(href, "https://local.invalid").searchParams;
    return renderToStaticMarkup(h(Page));
  });
  assert.match(pages[0], /panel-skills.*Redes.*Validada/);
  assert.match(pages[1], /panel-certificaciones.*Datos.*Rechazada.*Documentación incompleta/);
  assert.doesNotMatch(pages.join(""), /Registro ajeno/);
});
