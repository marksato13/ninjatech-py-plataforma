// D-19: Mapa de la guía SGSI. La lista es la versión de referencia: todo lo que muestra el
// mapa (pasos, capas con su descripción, flechas con su etiqueta y el detalle de cada paso)
// está también en la lista, que funciona en móvil y con teclado. El mapa respeta la
// reducción de movimiento.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import { montar } from "./soporte/pantalla.mjs";

const require = createRequire(import.meta.url);
const ts = require("typescript");
function cargar(file, modules = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => modules[name] ?? require(name), exports);
  return exports;
}
const guia = cargar("lib/sgsi/guia-datos.ts");
const datos = cargar("components/sgsi/datos.ts");
const sinEntidades = (html) => html.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

for (const vista of guia.VISTAS) {
  test(`«${vista.titulo}»: la lista tiene todo lo que muestra el mapa`, async () => {
    const p = await montar("components/sgsi/lista.tsx", { api: {}, reales: ["components/sgsi", "lib/sgsi"], exportar: "StepList", props: { vista } });
    const html = sinEntidades(p.render());
    // La leyenda del mapa también incluye capas sin pasos en este recorrido.
    for (const capa of datos.ORDEN_CAPA) {
      assert.ok(html.includes(guia.CAPAS[capa].titulo), "falta el nombre de " + capa);
      assert.ok(html.includes(guia.CAPAS[capa].descripcion), "falta la descripción de " + capa);
    }
    for (const nodo of vista.nodos) {
      for (const texto of [nodo.titulo, nodo.resumen, guia.CAPAS[nodo.capa].titulo, guia.CAPAS[nodo.capa].descripcion, ...nodo.detalle.split("\n\n"), nodo.norma, ...(nodo.entregables ?? [])]) {
        if (texto) assert.ok(html.includes(texto), `falta «${texto.slice(0, 60)}» de ${nodo.id}`);
      }
      for (const h of nodo.herramientas) {
        for (const texto of [h.nombre, h.papel, h.limite, guia.ORIGEN_ETIQUETA[h.origen]]) if (texto) assert.ok(html.includes(texto), `falta «${texto.slice(0, 60)}» de ${nodo.id}`);
        if (h.url) assert.ok(html.includes(`href="${h.url}"`), `falta el enlace de ${h.nombre}`);
      }
    }
    // Cada flecha del mapa, con su etiqueta, está en «Pasos relacionados».
    const { edges } = datos.construirGrafo(vista, null, false);
    for (const arista of edges) {
      const destino = vista.nodos.find((n) => n.id === arista.target).titulo;
      assert.ok(html.includes(arista.label ? `${destino} (${arista.label})` : destino), `falta la flecha ${arista.id}`);
    }
    // Cada paso se abre con teclado: es un <details> con su <summary>.
    assert.equal((html.match(/<summary/g) ?? []).length, vista.nodos.length);
  });
}

test("el mapa no anima las flechas con movimiento reducido", () => {
  const vista = guia.VISTAS[0];
  assert.ok(datos.construirGrafo(vista, null, false).edges.every((e) => e.animated));
  assert.ok(datos.construirGrafo(vista, null, true).edges.every((e) => !e.animated));
  // Y el CSS quita las transiciones del nodo.
  const css = readFileSync(new URL("../src/components/sgsi/mapa-guia.module.css", import.meta.url), "utf8");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.nodo \{ transition: none; \}/);
});

test("el mapa reparte los pasos por capa y marca el elegido", () => {
  const vista = guia.VISTAS[0];
  const { nodes } = datos.construirGrafo(vista, vista.nodos[0].id, false);
  assert.equal(nodes.length, vista.nodos.length);
  assert.equal(nodes.filter((n) => n.data.seleccionado).length, 1);
  for (const n of nodes) assert.equal(n.position.y, datos.ORDEN_CAPA.indexOf(n.data.guia.capa) * 165);
});

test("ningún estilo fijo queda en línea", () => {
  for (const archivo of ["mapa-guia.tsx", "mapa.tsx", "lista.tsx", "detalle.tsx"]) {
    const codigo = readFileSync(new URL(`../src/components/sgsi/${archivo}`, import.meta.url), "utf8");
    assert.doesNotMatch(codigo, /style=\{\{/, archivo);
  }
});
