import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const routes = ["/privacidad", "/condiciones"];

function load(file, fixtures = {}) {
  const source = readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => fixtures[name] ?? require(name), exports);
  return exports;
}

// Aislamos el contenido para que los enlaces del pie no oculten su ausencia junto al formulario.
const fixtures = {
  "@/lib/sitio": load("lib/sitio.ts", { "@/lib/capsulas": load("lib/capsulas.ts") }),
  "@/components/public/public-site": { PublicSite: ({ children }) => children },
  "@/components/public/home-scenes": { HomeScene: () => null },
  "@/components/dashboard/login-form": { LoginForm: () => createElement("form") },
};

for (const route of routes) {
  test(`${route} se muestra sin sesión y tiene título, descripción y URL canónica`, () => {
    const { default: Page, metadata } = load(`app/(public)${route}/page.tsx`, fixtures);
    assert.match(renderToStaticMarkup(createElement(Page)), /<h1\b[^>]*>\s*[^<\s]/);
    assert.match(metadata.title, /\S/);
    assert.match(metadata.description, /\S/);
    assert.equal(metadata.alternates.canonical, route);
  });
}

function checkLinks(html) {
  for (const route of routes) {
    assert.match(html, new RegExp(`<a\\b[^>]*\\shref="${route}"[^>]*>\\s*[^<\\s]`), `Falta el enlace a ${route}`);
  }
}

test("El pie público enlaza ambos avisos de acceso", () => {
  const { HomeFooter } = load("components/public/home-footer.tsx");
  checkLinks(renderToStaticMarkup(createElement(HomeFooter)));
});

test("El inicio de sesión enlaza ambos avisos junto al formulario", () => {
  const { default: LoginPage } = load("app/(public)/login/page.tsx", fixtures);
  const html = renderToStaticMarkup(createElement(LoginPage));
  assert.match(html, /<form\b/);
  checkLinks(html);
});
