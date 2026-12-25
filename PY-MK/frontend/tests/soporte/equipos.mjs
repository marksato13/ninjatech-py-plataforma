// Compila el inventario de equipos con sus piezas reales y las sustituciones de cada prueba.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { compileFunction } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");
const PIEZAS = { textos: "ts", datos: "ts", formulario: "tsx", agregar: "tsx", tarjeta: "tsx", filtros: "tsx" };

function load(file, fixtures = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL("../../src/" + file, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, (name) => Object.hasOwn(fixtures, name) ? fixtures[name] : require(name));
  return exports;
}

const { QK } = load("lib/query-keys.ts", { "@/lib/auth": {} });
const sesion = load("lib/session-expired.ts", { "@/lib/auth": {} });

export function prepararEquipos({ equipos = [], role = "admin", clientes = [], sedes = [], personas = [], error, buscar = "" } = {}) {
  const client = new QueryClient();
  const clave = QK.devices({ client_id: undefined, integration_id: undefined });
  client.setQueryData(clave, equipos);
  client.setQueryData(QK.clients(), clientes);
  client.setQueryData(QK.allClientSites(), sedes);
  client.setQueryData(QK.users(), personas);
  if (error) client.getQueryCache().find({ queryKey: clave }).setState({ status: "error", error });

  const modules = {
    "next/navigation": { useSearchParams: () => new URLSearchParams({ buscar }) },
    "@/lib/auth": { getStoredUser: () => ({ id: 7, role }), isAdminRole: (r) => r === "admin" || r === "super_admin" },
    "@/lib/api": {}, "@/lib/alerts": {}, "@/lib/query-keys": { QK }, "@/lib/session-expired": sesion,
    "@/lib/capsulas": { capsulaActiva: () => false }, "@/lib/labels": load("lib/labels.ts"),
    "@/components/portal/etiquetas": load("components/portal/etiquetas.ts"),
    "@/components/ui/marca-icono": { ConMarca: ({ nombre }) => nombre },
    "@/components/ui/modal": { Modal: () => null },
    "@/components/ui/empty-state": { EmptyState: ({ title }) => React.createElement("p", null, title) },
    "@/components/ui/query-state": { ErrorState: ({ children }) => React.createElement("p", { role: "alert" }, children), LoadingState: "p" },
    "@/components/devices/renewal-report": { RenewalReport: () => null },
    "@/components/devices/network-topology": { NetworkTopology: () => null },
    "@/components/devices/config-visualizer": { ConfigVisualizer: () => null },
    "./inventario.module.css": {}, "@/components/devices/inventario/inventario.module.css": {},
  };
  const loaded = {};
  for (const [name, ext] of Object.entries(PIEZAS)) {
    const get = () => loaded[name] ??= load(`components/devices/inventario/${name}.${ext}`, modules);
    for (const path of [`./${name}`, `@/components/devices/inventario/${name}`]) Object.defineProperty(modules, path, { get });
  }
  const page = load("app/(admin)/dashboard/devices/page.tsx", modules).default;
  return {
    pieza: (name) => modules[`./${name}`],
    ApiError: sesion.ApiError,
    html: () => renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, React.createElement(page))),
  };
}

/** Las props del primer elemento que cumple, entrando en los componentes sin estado. */
export function buscarProps(node, match) {
  if (Array.isArray(node)) {
    for (const hijo of node) {
      const r = buscarProps(hijo, match);
      if (r) return r;
    }
    return undefined;
  }
  if (!React.isValidElement(node)) return undefined;
  if (match(node)) return node.props;
  return buscarProps(typeof node.type === "function" ? node.type(node.props) : node.props.children, match);
}
