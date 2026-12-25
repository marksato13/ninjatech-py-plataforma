import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

import { buscarProps } from "./soporte/equipos.mjs";

const require = createRequire(import.meta.url);
const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");

function load(file, fixtures = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => (Object.hasOwn(fixtures, name) ? fixtures[name] : require(name)), exports);
  return exports;
}

const { QK } = load("lib/query-keys.ts", { "@/lib/auth": {} });
const { ApiError } = load("lib/session-expired.ts", { "@/lib/auth": {} });
const roles = load("lib/role-utils.ts");
const avatar = load("components/ui/avatar.tsx", { "@/lib/role-utils": roles, "@/lib/media": load("lib/media.ts") });
const date = load("components/ui/date-label.tsx");
const button = load("components/ui/button.tsx");
const PIEZAS = { datos: "ts", filtros: "tsx", acciones: "tsx", editar: "tsx", perfil: "tsx", tabla: "tsx" };

const data = [
  ["super_admin", "Fabi Díaz"], ["admin", "Bruno Ramos"], ["client", "Ana Sol"],
  ["collaborator", "Nina Ruiz"], ["partner", "Inés López"], ["partner", "Eva Soto"],
].map(([role_code, full_name], i) => ({
  id: i + 1, role_code, full_name, email: `cuenta${i + 1}@example.test`, is_active: i !== 5,
}));

function preparar({ usuarios = data, sesion = { id: 2, role: "admin" }, error } = {}) {
  const client = new QueryClient();
  client.setQueryData(QK.users(), usuarios);
  if (error) client.getQueryCache().find({ queryKey: QK.users() }).setState({ status: "error", error });
  const css = new Proxy({}, { get: (_, clase) => clase });
  const modules = {
    "@/lib/api": {}, "@/lib/alerts": {}, "@/lib/query-keys": { QK }, "@/lib/session-expired": { ApiError },
    "@/lib/auth": { getStoredUser: () => sesion }, "@/lib/role-utils": roles, "@/lib/constants": load("lib/constants.ts"),
    "@/lib/hooks/use-bulk-selection": load("lib/hooks/use-bulk-selection.ts"),
    "@/components/forms/user-form": {}, "@/components/usuarios/backup-codes": {},
    "@/components/usuarios/enlace-clave": { EnlaceClave: () => null },
    "@/components/ui/avatar": avatar, "@/components/ui/date-label": date, "@/components/ui/button": button,
    "@/components/ui/user-card": load("components/ui/user-card.tsx", { "./avatar": avatar, "./date-label": date, "@/lib/role-utils": roles }),
    "@/components/ui/view-mode-toggle": { ViewModeToggle: () => null },
    "@/components/ui/bulk-action-bar": { BulkActionBar: () => null },
    "@/components/ui/pagination": { Pagination: () => null },
    "@/components/ui/modal": { Modal: ({ isOpen, children }) => (isOpen ? children : null) },
    "@/components/ui/dropdown-menu": { DropdownMenu: ({ children }) => children },
    "@/components/ui/empty-state": { EmptyState: ({ title }) => title },
    "@/components/ui/query-state": load("components/ui/query-state.tsx", { "./button": button }),
    "./directorio.module.css": { default: css, __esModule: true },
  };
  const loaded = {};
  for (const [name, ext] of Object.entries(PIEZAS)) {
    const get = () => (loaded[name] ??= load(`components/usuarios/directorio/${name}.${ext}`, modules));
    for (const path of [`./${name}`, `@/components/usuarios/directorio/${name}`]) Object.defineProperty(modules, path, { get });
  }
  const html = (nodo) => renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, nodo));
  const { TablaDeUsuarios } = modules["./tabla"], { AccionesDeUsuario } = modules["./acciones"];
  return {
    pieza: (name) => modules[`./${name}`],
    html,
    pagina: () => html(React.createElement(load("app/(admin)/dashboard/users/page.tsx", modules).default)),
    tabla: (lista = usuarios) => html(React.createElement(TablaDeUsuarios, {
      usuarios: lista, sesion, pagina: 1, onPagina() {}, acciones: () => null,
    })),
    acciones: (id) => html(React.createElement(AccionesDeUsuario, { usuario: usuarios.find((u) => u.id === id), sesion, onAbrir() {} })),
  };
}

const { filtrar, gruposDe, SIN_FILTROS, ordenar, cambios, fichaDe, errorDe, diaEnLima } = preparar().pieza("datos");
const ids = (filtros, lista = data) => filtrar(lista, { ...SIN_FILTROS, ...filtros }).map((u) => u.id);
const JEFE = { id: 1, role: "super_admin" };

function expectAccounts(html, esperados) {
  assert.deepEqual((html.match(/cuenta\d+@example\.test/g) ?? []).sort(), esperados.map((id) => `cuenta${id}@example.test`).sort());
}

test("Cada aliado aparece una vez bajo Aliados y una vez en la tabla de Usuarios", () => {
  for (const sesion of [JEFE, { id: 2, role: "admin" }]) {
    const vista = preparar({ sesion });
    const html = vista.pagina();
    expectAccounts(html, data.map((u) => u.id));
    const grupos = html.match(/<h3[^>]*>Aliados<\/h3>[\s\S]*?<\/section>/g) ?? [];
    assert.equal(grupos.length, 1);
    expectAccounts(grupos[0], [5, 6]);
    assert.match(grupos[0], /<span[^>]*>2<\/span>/);
    const tabla = vista.tabla();
    expectAccounts(tabla, data.map((u) => u.id));
    assert.equal(tabla.match(/data-label="Rol">Aliado<\/td>/g)?.length, 2);
  }
});

test("Las pastillas de rol cuentan, marcan la elegida y vuelven a pulsarse para quitarla", () => {
  const { pieza } = preparar();
  const pulsar = (rol) => {
    let cambio;
    const arbol = pieza("filtros").FiltrosDeUsuarios({
      usuarios: data, filtros: { ...SIN_FILTROS, rol }, total: 2, onCambio: (c) => { cambio = c; }, onLimpiar() {},
    });
    const props = buscarProps(arbol, (n) => n.type === "button" && React.Children.toArray(n.props.children).join("") === "Aliado (2)");
    props.onClick();
    return [props["aria-pressed"], cambio];
  };
  assert.deepEqual(pulsar(""), [false, { rol: "partner" }]);
  assert.deepEqual(pulsar("partner"), [true, { rol: "" }]);
});

test("Rol, estado y texto se combinan", () => {
  assert.deepEqual(ids({}), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(ids({ rol: "partner" }), [5, 6]);
  assert.deepEqual(ids({ rol: "partner", estado: "inactive", buscar: "Soto" }), [6]);
  assert.deepEqual(ids({ rol: "partner", estado: "inactive", buscar: "Inés" }), []);
});

test("Se busca por etiqueta singular, plural, código, nombre o correo", () => {
  for (const buscar of [" Aliado ", "ALIADOS", "partner"]) assert.deepEqual(ids({ buscar }), [5, 6]);
  assert.deepEqual(ids({ buscar: "López" }), [5]);
  assert.deepEqual(ids({ buscar: "cuenta6@" }), [6]);
});

test("«Hasta» incluye el día elegido y los días son los de Lima", () => {
  // 03:00 UTC del 26 son las 22:00 del 25 en Lima.
  const lista = [{ ...data[0], created_at: "2026-12-26T03:00:00" }, { ...data[1], created_at: null }];
  assert.equal(diaEnLima("2026-12-26T03:00:00"), "2026-12-25");
  assert.deepEqual(ids({ creadoHasta: "2026-12-25" }, lista), [1]);
  assert.deepEqual(ids({ creadoDesde: "2026-12-25", creadoHasta: "2026-12-25" }, lista), [1]);
  assert.deepEqual(ids({ creadoDesde: "2026-12-26" }, lista), []);
  assert.match(renderToStaticMarkup(React.createElement(date.DateLabel, { value: "2026-12-26T03:00:00" })), />25\/12\/2026</);
});

test("Una cuenta con un rol nuevo no desaparece de la lista", () => {
  const grupos = gruposDe([...data, { ...data[0], id: 9, role_code: "auditor" }]);
  assert.deepEqual(grupos.at(-1).usuarios.map((u) => u.id), [9]);
});

test("Al ordenar, lo que no tiene dato va al final en los dos sentidos", () => {
  const lista = [{ id: 1 }, { id: 2, last_login_at: "2026-01-01" }, { id: 3, last_login_at: "2026-02-01" }];
  const orden = (asc) => ordenar(lista, { columna: "last_login_at", asc }).map((u) => u.id);
  assert.deepEqual(orden(true), [2, 3, 1]);
  assert.deepEqual(orden(false), [3, 2, 1]);
});

test("Un administrador solo ve «Editar» donde el servidor se lo permite", () => {
  const admin = preparar({ usuarios: [...data, { ...data[1], id: 8 }] });
  for (const [id, puede] of [[1, false], [8, false], [2, true], [3, true], [4, true], [5, true]]) {
    assert.equal(/aria-label="Editar /.test(admin.acciones(id)), puede, `cuenta ${id}`);
    assert.doesNotMatch(admin.acciones(id), /Archivar|Eliminar|Restablecer/);
  }
});

test("El superadministrador no puede borrar ni archivar su propia cuenta, tampoco en bloque", () => {
  const jefe = preparar({ sesion: JEFE });
  assert.match(jefe.acciones(1), /Mis códigos de respaldo/);
  assert.doesNotMatch(jefe.acciones(1), /Archivar|Eliminar|Restablecer/);
  assert.match(jefe.acciones(3), /Restablecer contraseña[\s\S]*Archivar cuenta[\s\S]*Eliminar/);
  assert.doesNotMatch(jefe.acciones(6), /Restablecer/);
  assert.doesNotMatch(jefe.tabla(), /Seleccionar a Fabi/);
  assert.match(jefe.tabla(), /Seleccionar a Ana Sol/);
  assert.doesNotMatch(preparar().tabla(), /type="checkbox"/);
});

function campo(nombre, id, sesion = JEFE) {
  const usuario = data.find((u) => u.id === id);
  const arbol = preparar().pieza("editar").FormularioUsuario({
    usuario, ficha: fichaDe(usuario), sesion, guardando: false, hayCambios: false, onCambio() {}, onDescartar() {}, onGuardar() {},
  });
  return buscarProps(arbol, (n) => n.props.name === nombre);
}
const opciones = (props) => React.Children.toArray(props.children).map((o) => o.props.value);

test("El filtro de aliados no amplía el cambio de rol de administradores ni superadministradores", () => {
  assert.equal(campo("rol", 3, { id: 2, role: "admin" }), undefined);
  assert.deepEqual(opciones(campo("rol", 3)).sort(), ["admin", "client", "collaborator", "super_admin"]);
});

test("Editar un aliado deja el rol sin elegir y no lo envía", () => {
  assert.equal(campo("rol", 5).value, "");
  assert.equal(opciones(campo("rol", 5))[0], "");
  const antes = fichaDe(data[4]);
  assert.deepEqual(cambios(antes, { ...antes, cargo: "Otro", otroCargo: " Diseño " }), { job_title: "Diseño" });
});

test("Nadie puede quitarse a sí mismo el acceso", () => {
  assert.equal(campo("activo", 1).disabled, true);
  assert.equal(campo("activo", 3).disabled, false);
});

test("Solo viaja lo que cambió", () => {
  const antes = fichaDe({ ...data[2], job_title: "Jefa de planta" });
  assert.deepEqual([antes.cargo, antes.otroCargo], ["Otro", "Jefa de planta"]);
  assert.deepEqual(cambios(antes, { ...antes, nombre: " Ana Sol " }), {});
  assert.deepEqual(cambios(antes, { ...antes, rol: "admin", activo: false }), { is_active: false, role_code: "admin" });
  assert.deepEqual(cambios(antes, { ...antes, cargo: "" }), { job_title: null });
  assert.equal(errorDe({ ...antes, otroCargo: " " }), "Especifica el cargo.");
  assert.equal(errorDe(fichaDe({ ...data[2], job_title: "Otro" })), "");
  assert.equal(errorDe({ ...antes, nombre: " " }), "Escribe el nombre completo.");
});

test("Un corte al refrescar conserva la lista; perder el acceso la retira", () => {
  const corte = preparar({ error: new Error("Sin conexión") }).pagina();
  assert.match(corte, /cuenta3@example\.test/);
  assert.match(corte, /últimos datos recibidos[\s\S]*Reintentar/);
  assert.doesNotMatch(preparar({ error: new ApiError("No", 403) }).pagina(), /cuenta3@example\.test/);
});