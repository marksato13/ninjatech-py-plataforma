import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { estados } from "./soporte/estados.mjs";

const require = createRequire(import.meta.url);
const { createElement: h } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { ErrorState, LoadingState } = estados["@/components/ui/query-state"];
const src = fileURLToPath(new URL("../src/", import.meta.url));

test("Una carga se anuncia y un error avisa con opción de reintentar", () => {
  assert.match(renderToStaticMarkup(h(LoadingState, null, "Cargando…")), /role="status"/);
  const error = renderToStaticMarkup(h(ErrorState, { onRetry() {}, retrying: true }, "Falló"));
  assert.match(error, /role="alert"/);
  assert.match(error, /<button[^>]*disabled[^>]*>.*Reintentar/);
  assert.doesNotMatch(renderToStaticMarkup(h(ErrorState, null, "Sin acceso")), /<button/);
});

test("La caja de vacío no se usa para cargas ni errores", () => {
  const malos = readdirSync(src, { recursive: true })
    .filter((file) => file.endsWith(".tsx"))
    .filter((file) => /className="empty-state[^>]*(role="alert"|>\s*(Cargando|No se pud))/.test(readFileSync(src + file, "utf8")));
  assert.deepEqual(malos, []);
});