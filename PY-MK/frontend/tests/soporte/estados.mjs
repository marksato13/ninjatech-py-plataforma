// Piezas reales de carga, error y vacío para las pruebas que compilan una pantalla suelta.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const ts = require("typescript");

function load(file, modules = {}) {
  const source = readFileSync(new URL(`../../src/components/ui/${file}.tsx`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => modules[name] ?? require(name), exports);
  return exports;
}

const button = load("button");

export const estados = {
  "@/components/ui/empty-state": load("empty-state", { "./button": button, "./icon-container": load("icon-container") }),
  "@/components/ui/query-state": load("query-state", { "./button": button }),
};