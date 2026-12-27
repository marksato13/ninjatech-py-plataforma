// Monta una pantalla del cliente con sus piezas reales y una API falsa, y conserva su
// estado entre renders para poder pulsar botones, escribir y simular fallos de red.
import fs from "node:fs";
import path from "node:path";
import Module, { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const React = require("react");
const runtime = require("react/jsx-runtime");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../src");

function compile(file) {
  return ts.transpileModule(fs.readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText;
}

// Una sola copia para todas las pantallas: así `instanceof ApiError` funciona en las pruebas.
const sessionFile = path.join(SRC, "lib/session-expired.ts");
const sessionModule = new Module(sessionFile);
sessionModule.require = (name) => (name === "@/lib/auth" ? { clearSession() {} } : require(name));
sessionModule._compile(compile(sessionFile), sessionFile);
export const { ApiError, SessionExpiredError } = sessionModule.exports;

const CAMPOS = ["input", "select", "textarea"];
// Texto de una etiqueta sin contar el de sus campos ni el de las opciones.
function textoVisible(children) {
  return (Array.isArray(children) ? children : [children]).map((c) => {
    if (typeof c === "string" || typeof c === "number") return String(c);
    if (c && typeof c === "object" && c.props && !CAMPOS.includes(c.type) && c.type !== "option") return textoVisible(c.props.children);
    return "";
  }).join("").replace(/\s+/g, " ").trim();
}
function campoDentro(children) {
  for (const c of Array.isArray(children) ? children.flat(Infinity) : [children]) {
    if (!c || typeof c !== "object" || !c.props) continue;
    if (CAMPOS.includes(c.type)) return c;
    const dentro = campoDentro(c.props.children);
    if (dentro) return dentro;
  }
  return null;
}

function botonesEnvio(children, encontrados = []) {
  for (const c of Array.isArray(children) ? children.flat(Infinity) : [children]) {
    if (!c || typeof c !== "object" || !c.props) continue;
    if (c.type === "button" && c.props.type === "submit") encontrados.push(c);
    else botonesEnvio(c.props.children, encontrados);
  }
  return encontrados;
}

const texto = (children) => (Array.isArray(children) ? children : [children]).filter((c) => typeof c === "string").join("").trim();

/**
 * @param {string} file ruta desde `src/`.
 * @param {object} opts
 * @param {Record<string, unknown>} opts.api valores que devuelve cada función de `@/lib/api`.
 * @param {string[]} [opts.reales] prefijos de `src/` que se compilan de verdad; el resto de `@/` es vacío.
 * @param {Record<string, unknown>} [opts.fixtures] módulos simulados por nombre.
 * @param {Record<string, Error>} [opts.fallan] funciones de la API que fallan desde el principio.
 * @param {string} [opts.exportar] pieza que se monta, si no es la exportación por defecto.
 * @param {Record<string, unknown>} [opts.props] propiedades de esa pieza.
 * @param {boolean} [opts.mutaciones] `useMutation` ejecuta de verdad `mutationFn`, `onSuccess` y `onError`.
 */
export async function montar(file, { api: values, reales = [], fixtures = {}, fallan = {}, exportar = "default", props = {}, mutaciones = false }) {
  const failures = new Map(Object.entries(fallan));
  const calls = [];
  const llamadas = [];
  const api = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, async (...args) => {
    calls.push(name);
    llamadas.push([name, args]);
    if (failures.has(name)) throw failures.get(name);
    return typeof value === "function" ? value(...args) : value;
  }]));
  const queries = new Map();
  const results = new Map();
  const state = [];
  let hook = 0;
  const buttons = new Map();
  const fields = new Map();
  const modals = new Map();
  const cache = new Map();
  const pendientes = [];
  const envios = new Map();
  const siempre = ["components/ui/query-state", "components/ui/button", "components/ui/empty-state", "components/ui/icon-container"];

  function resolver(name, parent) {
    const base = name.startsWith("@/") ? path.join(SRC, name.slice(2)) : name.startsWith(".") ? path.resolve(path.dirname(parent), name) : null;
    if (!base) return null;
    const rel = path.relative(SRC, base).split(path.sep).join("/");
    if (![...siempre, ...reales].some((prefix) => rel.startsWith(prefix))) return null;
    return [".tsx", ".ts", "/index.ts"].map((ext) => base + ext).find((f) => fs.existsSync(f));
  }

  function requireFor(parent) {
    return (name) => {
      if (name in fixtures) return fixtures[name];
      if (name.endsWith(".module.css")) return { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) };
      if (name === "@/lib/session-expired") return sessionModule.exports;
      const real = resolver(name, parent);
      if (real) return load(real);
      if (name === "@/components/ui/modal") return {
        Modal: ({ isOpen, title, children, onClose }) => {
          if (isOpen) modals.set(title, onClose);
          return isOpen ? React.createElement("dialog", { open: true, title }, children) : null;
        },
      };
      if (name === "react") return {
        ...React,
        useState(initial) {
          const index = hook++;
          if (!(index in state)) state[index] = typeof initial === "function" ? initial() : initial;
          return [state[index], (value) => { state[index] = typeof value === "function" ? value(state[index]) : value; }];
        },
      };
      if (name === "react/jsx-runtime") {
        const capture = (type, props, key) => {
          const label = props?.["aria-label"] ?? texto(props?.children);
          if (type === "button" && label && !buttons.has(label)) buttons.set(label, props);
          // Sin `aria-label`, un campo dentro de su <label> se busca por su texto de ejemplo.
          const field = props?.["aria-label"] ?? props?.placeholder;
          if (["input", "select", "textarea"].includes(type) && field) fields.set(field, props.onChange);
          // Un botón «submit» sin onClick envía su formulario: se recuerda qué onSubmit llama.
          if (type === "form" && props?.onSubmit) {
            for (const boton of botonesEnvio(props.children)) envios.set(boton.props["aria-label"] ?? texto(boton.props.children), props.onSubmit);
          }
          // Un campo dentro de su <label> visible también se busca por el texto de esa etiqueta.
          // Con dos iguales gana el último dibujado: el de un diálogo abierto sobre la página.
          if (type === "label") {
            const nombre = textoVisible(props?.children);
            const campo = campoDentro(props?.children);
            if (nombre && campo) fields.set(nombre, campo.props.onChange);
          }
          return (Array.isArray(props?.children) ? runtime.jsxs : runtime.jsx)(type, props, key);
        };
        return { ...runtime, jsx: capture, jsxs: capture };
      }
      if (name === "next/link") return { __esModule: true, default: ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children) };
      if (name === "@/lib/api") return api;
      if (name === "@/lib/query-keys") return { QK: new Proxy({}, { get: (_, key) => (...args) => [key, ...args] }) };
      if (name === "@tanstack/react-query") return {
        useQuery: (options) => {
          const key = JSON.stringify(options.queryKey);
          queries.set(key, options);
          const result = results.get(key);
          const enabled = options.enabled !== false;
          return {
            isLoading: enabled && !result, isPending: !result, isFetching: false, isError: false, error: null,
            isSuccess: !!result && !result.isError, ...result, refetch: () => run(key),
          };
        },
        useQueryClient: () => ({ invalidateQueries() {}, setQueryData() {} }),
        useMutation: (options) => {
          if (!mutaciones) return { mutate() {}, isPending: false };
          // Ocupa un hueco de estado, como un hook más, para recordar si está en curso.
          const index = hook++;
          if (!(index in state)) state[index] = { isPending: false };
          const slot = state[index];
          const lanzar = async (vars) => {
            slot.isPending = true;
            try {
              const data = await options.mutationFn(vars);
              slot.isPending = false;
              await options.onSuccess?.(data, vars);
              return data;
            } catch (error) {
              slot.isPending = false;
              await options.onError?.(error, vars);
            } finally {
              await options.onSettled?.();
            }
          };
          return { mutate: (vars) => { pendientes.push(lanzar(vars)); }, mutateAsync: lanzar, isPending: slot.isPending };
        },
      };
      if (name.startsWith("@/")) return new Proxy({}, { get: () => () => null });
      return require(name);
    };
  }

  function load(target) {
    if (cache.has(target)) return cache.get(target).exports;
    const loaded = new Module(target);
    loaded.filename = target;
    loaded.paths = Module._nodeModulePaths(SRC);
    loaded.require = requireFor(target);
    cache.set(target, loaded);
    loaded._compile(compile(target), target);
    return loaded.exports;
  }

  async function run(key) {
    const options = queries.get(key);
    if (options.enabled === false) return;
    // Una consulta que no responde a tiempo sigue «cargando». Recibe un contexto vacío, como `{ signal }`.
    const pendiente = Symbol("pendiente");
    try {
      const data = await Promise.race([options.queryFn({ signal: undefined }), new Promise((resolve) => setTimeout(resolve, 20, pendiente))]);
      if (data !== pendiente) results.set(key, { ...results.get(key), data, isLoading: false, isError: false, error: null, isSuccess: true });
    }
    catch (error) { results.set(key, { ...results.get(key), error, isLoading: false, isError: true, isSuccess: false }); }
  }

  const Page = load(path.join(SRC, file))[exportar];
  const render = () => {
    hook = 0;
    buttons.clear();
    envios.clear();
    fields.clear();
    modals.clear();
    return renderToStaticMarkup(React.createElement(Page, props));
  };
  const refresh = async () => { await Promise.all([...queries.keys()].map(run)); return render(); };
  const press = async (label) => {
    const props = buttons.get(label);
    if (!props) throw new Error(`No hay botón «${label}». Hay: ${[...buttons.keys()].join(", ")}`);
    if (props.onClick) await props.onClick({ preventDefault() {} });
    else if (!props.disabled) await envios.get(label)?.({ preventDefault() {} });
    await new Promise((resolve) => setImmediate(resolve));
    return render();
  };
  const type = (label, value) => {
    const onChange = fields.get(label);
    if (!onChange) throw new Error(`No hay campo «${label}». Hay: ${[...fields.keys()].join(", ")}`);
    onChange({ target: { value } });
    return render();
  };
  render();
  await refresh();
  // Para campos que no reciben texto, como uno de archivo: se pasa el evento entero.
  const cambiar = async (label, event) => {
    const onChange = fields.get(label);
    if (!onChange) throw new Error(`No hay campo «${label}». Hay: ${[...fields.keys()].join(", ")}`);
    await onChange(event);
    await new Promise((resolve) => setImmediate(resolve));
    return render();
  };
  // Envía el formulario de un botón «submit», aunque otro botón se llame igual.
  const enviar = async (label) => {
    const onSubmit = envios.get(label);
    if (!onSubmit) throw new Error(`No hay formulario que envíe «${label}». Hay: ${[...envios.keys()].join(", ")}`);
    await onSubmit({ preventDefault() {} });
    await new Promise((resolve) => setImmediate(resolve));
    return render();
  };
  // Espera a que terminen las mutaciones lanzadas y vuelve a dibujar.
  const esperar = async () => { while (pendientes.length) await pendientes.shift(); return render(); };
  return { failures, calls, llamadas, render, refresh, press, type, cambiar, enviar, esperar, buttons, fields, modals };
}
