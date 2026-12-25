import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { createElement: h } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function load(file, data) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/components/proyectos/${file}.tsx`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const modules = {
    "@tanstack/react-query": {
      useQueryClient: () => ({}),
      useQuery: ({ queryKey, enabled = true }) => ({ data: enabled ? data[queryKey] : undefined, isSuccess: enabled }),
    },
    "@/components/ui/modal": { Modal: ({ children }) => h("dialog", null, children) },
    "@/lib/query-keys": { QK: new Proxy({}, { get: (_, key) => () => key }) },
    "./project-info": { fechaDia: () => "01/01/2026" },
  };
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => modules[name] ?? (name.startsWith("@/") ? {} : require(name)), exports);
  return exports;
}

const skills = [{ id: 5, name: "Redes" }, { id: 6, name: "Nube" }];
const projectSkills = [{ id: 1, project_id: 3, skill_id: 5, skill_name: "Redes", level: "Senior", is_required: true }];

test("solo se ofrecen las habilidades que el proyecto todavía no pide, y se pueden quitar", () => {
  const { ProjectSkills } = load("project-skills", { skills, projectSkills });
  const html = renderToStaticMarkup(h(ProjectSkills, { projectId: 3, canEdit: true }));
  assert.match(html, /aria-label="Quitar Redes"/);
  assert.match(html, /<option value="6">Nube/);
  assert.doesNotMatch(html, /<option value="5">/);
});

test("en solo lectura no se ofrece agregar, quitar ni recalcular", () => {
  const { ProjectSkills } = load("project-skills", { skills, projectSkills });
  const html = renderToStaticMarkup(h(ProjectSkills, { projectId: 3, canEdit: false }));
  assert.match(html, /Redes/);
  assert.doesNotMatch(html, /Agregar habilidad<|Quitar/);
  const { ProjectRecommendations } = load("project-recommendations", {
    projectRecommendations: [{ id: 1, user_id: 2, user_name: "Persona", score: 3, reason_json: "{\"matches\":[{}]}" }, { id: 2, user_id: 3, user_name: "Otra", score: 1, reason_json: "roto" }],
  });
  const draw = (canEdit) => renderToStaticMarkup(h(ProjectRecommendations, { projectId: 3, canEdit }));
  assert.doesNotMatch(draw(false), /Recalcular/);
  assert.match(draw(true), /Recalcular/);
  assert.match(draw(true), /Mayor puntuación 3\.00[\s\S]*Coincidencias: 1[\s\S]*Coincidencias: 0/);
});