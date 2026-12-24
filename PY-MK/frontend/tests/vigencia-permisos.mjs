import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const React = require("react");
const jsx = require("react/jsx-runtime");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

function load(file, fixtures, DateClass = Date) {
  const source = readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { fileName: file, compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } });
  const exports = {};
  compileFunction(outputText, ["require", "exports", "Date"])(name => fixtures[name] ?? require(name), exports, DateClass);
  return exports;
}

const code = "training.instructor";
const label = "Instructor de rutas";
const saved = "2027-01-10";
const moduleDate = "2027-03-01";
const entry = { code, label, description: "Asignar rutas", module: "training", roles: ["admin", "collaborator"] };
const person = {
  user_id: 16, full_name: "Persona de prueba", email: "prueba@example.invalid", role_code: "collaborator",
  is_active: true, modules: { training: { level: "read", source: "user", override: "read" } },
  module_expirations: { training: moduleDate },
};
const url = "/module-access/16/levels";

function screen({ override = true, expires = saved, role = "super_admin", user = {}, permission = entry,
  templateBusy = false, pending = false, failed = false } = {}) {
  const account = {
    ...person,
    capabilities: { [code]: { granted: override === true, override, source: override === null ? "role" : "user" } },
    permission_expirations: expires ? { [code]: expires } : {},
    ...user,
  };
  const matrix = {
    users: [account], levels: ["none", "read", "write"], lines: [], capabilities: [permission],
    modules: [{ code: "training", label: "Formación", group: "Equipo", roles: ["collaborator", "admin"] }],
  };
  const requests = [], errors = [], inputs = [], buttons = [], forms = [];
  const values = new Map();
  let now = "2026-12-15T04:59:59Z";
  class Clock extends Date { constructor() { super(now); } }
  // El servidor de React identifica cada control. Conservamos solo sus cambios entre renders de la prueba.
  const react = { ...React, useState(initial) {
    const id = React.useId();
    return [values.has(id) ? values.get(id) : initial, value => values.set(id, value)];
  } };
  const capture = render => (type, props, key) => {
    if (type === "input") inputs.push(props);
    if (type === "button") buttons.push(props);
    if (type === "form") forms.push(props);
    return render(type, props, key);
  };
  const fixtures = {
    react,
    "react/jsx-runtime": { ...jsx, jsx: capture(jsx.jsx), jsxs: capture(jsx.jsxs) },
    "@/lib/api/accesos": load("lib/api/accesos.ts", {
      "./client": { request: (path, { method, body }) => requests.push({ path, method, body: JSON.parse(body) }) },
    }),
    "@/lib/role-utils": load("lib/role-utils.ts", {}),
    "@/lib/alerts": { notifyError: title => errors.push(title) },
    "@/lib/auth": { getStoredUser: () => ({ role }) },
    "@/lib/query-keys": { QK: { accessMatrix: () => ["matrix"], accessTemplates: () => ["access", "templates"] } },
    "@tanstack/react-query": {
      useQueryClient: () => ({ cancelQueries: async () => {} }),
      useQuery: ({ queryKey }) => ({
        data: queryKey[0] === "matrix" ? matrix : [], isSuccess: !failed, isError: failed, error: new Error("Sin acceso"),
      }),
      useMutation: ({ mutationFn }) => ({
        isPending: pending, variables: pending ? { kind: "person", id: 16, code } : undefined, mutate: mutationFn,
      }),
      useIsMutating: () => Number(templateBusy),
    },
  };
  const Page = load("app/(admin)/dashboard/settings/accesos/page.tsx", fixtures, Clock).default;
  function render() {
    inputs.length = buttons.length = forms.length = 0;
    return renderToStaticMarkup(React.createElement(Page));
  }
  render();
  buttons.find(button => "aria-pressed" in button)?.onClick();
  return {
    html: render(), render, errors, requests, forms, buttons,
    dates: () => inputs.filter(input => input.type === "date"),
    toggle: () => inputs.find(input => input.role === "switch"),
    edit(value) {
      this.dates().at(-1).onChange({ currentTarget: { value } });
      return render();
    },
    midnight() { now = "2026-12-15T05:00:00Z"; },
  };
}

test("Concesiones y restricciones tienen fecha propia, sin reenviar el ajuste del módulo", async () => {
  for (const override of [true, false]) {
    const view = screen({ override });
    assert.equal(view.toggle().checked, override);
    const [module, permission] = view.dates();
    assert.equal(module.value, moduleDate);
    assert.equal(permission.value, saved);
    assert.equal(permission.min, "2026-12-14");
    assert.match(view.html, /Incluye todo el día en hora de Lima/);
    view.edit(permission.min);
    view.forms.at(-1).onSubmit({ preventDefault() {} });
    await Promise.resolve();
    assert.deepEqual(view.requests, [{ path: url, method: "PUT", body: { permission_expirations: { [code]: permission.min } } }]);
  }
});

test("Se puede quitar la fecha, cambiar solo el permiso o volver al rol con operaciones separadas", async () => {
  const cases = [
    [view => view.buttons.find(button => button["aria-label"] === "Quitar fecha · " + label).onClick(),
      { permission_expirations: { [code]: null } }],
    [view => view.toggle().onChange({ currentTarget: { checked: false } }), { capabilities: { [code]: false } }],
    [view => view.buttons.find(button => button["aria-label"] === "Volver a lo de su rol y línea · " + label).onClick(),
      { capabilities: { [code]: null } }],
    [view => view.forms[0].onSubmit({ preventDefault() {} }), null],
  ];
  for (const [change, body] of cases) {
    const view = screen();
    change(view);
    await Promise.resolve();
    assert.deepEqual(view.requests, body ? [{ path: url, method: "PUT", body }] : []);
  }
});

test("Un módulo cerrado permite retirar el ajuste sin habilitar el permiso ni modificar su fecha", async () => {
  const user = { modules: { training: { level: "none", source: "line", override: null } } };
  for (const override of [true, false]) {
    for (const expires of [saved, null]) {
      const view = screen({ override, expires, user });
      assert.equal(view.toggle().disabled, true);
      assert.equal(view.dates().at(-1).disabled, true);
      const reset = view.buttons.find(button => button["aria-label"] === "Volver a lo de su rol y línea · " + label);
      assert.ok(!reset["aria-disabled"]);
      reset.onClick();
      await Promise.resolve();
      assert.deepEqual(view.requests, [{ path: url, method: "PUT", body: { capabilities: { [code]: null } } }]);
    }
  }
});

test("Sin ajuste personal no hay fecha y un ajuste nuevo parte sin vencimiento", () => {
  const inherited = screen({ override: null, expires: null });
  assert.equal(inherited.dates().length, 1);
  assert.doesNotMatch(inherited.html, /Fecha de fin · Instructor/);
  const fresh = screen({ expires: null });
  assert.equal(fresh.dates()[1].value, "");
  assert.doesNotMatch(fresh.html, /Quitar fecha/);
});

test("El límite se vuelve a comprobar al guardar tras medianoche en Lima", async () => {
  const view = screen();
  assert.match(view.edit("2026-12-13"), /Elige hoy o un día posterior/);
  assert.equal(view.dates()[1]["aria-invalid"], true);
  view.edit("2026-12-14");
  view.midnight();
  view.forms[1].onSubmit({ preventDefault() {} });
  await Promise.resolve();
  assert.deepEqual(view.requests, []);
  assert.deepEqual(view.errors, ["Fecha de fin inválida"]);
  view.render();
  assert.equal(view.dates()[1].min, "2026-12-15");
});

test("No se editan permisos de perfiles fijos, módulos cerrados, roles incompatibles ni solicitudes pendientes", () => {
  for (const options of [
    { user: { is_active: false } }, { user: { modules: { training: { level: "none", source: "role", override: null } } } },
    { permission: { ...entry, roles: ["admin"] } }, { pending: true }, { templateBusy: true },
  ]) {
    const view = screen(options);
    assert.equal(view.toggle().disabled, true);
    assert.equal(view.dates().at(-1).disabled, true);
    assert.equal(view.buttons.find(button => button.children === "Quitar fecha").disabled, true);
  }
  for (const role_code of ["client", "super_admin"]) {
    const view = screen({ user: { role_code } });
    assert.equal(view.dates().length, 0);
    assert.equal(view.toggle().disabled, true);
  }
  assert.equal(screen({ role: "admin" }).dates().length, 0);
  assert.equal(screen({ failed: true }).dates().length, 0);
});
