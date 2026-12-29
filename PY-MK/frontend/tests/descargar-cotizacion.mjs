// D-40: descargar la cotización en PDF desde la ficha, del equipo o del cliente.
import assert from "node:assert/strict";
import { test } from "node:test";
import { montar } from "./soporte/pantalla.mjs";

const reales = ["components/ordenes/descargar-cotizacion", "components/ninja-dev/etiquetas"];
const boton = async (q, fallan = {}) => {
  const avisos = [];
  const p = await montar("components/ordenes/descargar-cotizacion.tsx", {
    exportar: "DescargarCotizacion", reales, fallan, props: { q },
    api: { downloadQuotePdf: undefined },
    fixtures: { "@/lib/alerts": { notifyError: (t) => avisos.push(t) } },
  });
  return { ...p, avisos };
};

test("descarga el PDF con su número y versión", async () => {
  const p = await boton({ id: 3, number: "COT-0003", version: 2, status: "sent" });
  p.render();
  await p.press("Descargar PDF");
  assert.deepEqual(p.llamadas, [["downloadQuotePdf", [3, "COT-0003-v2"]]]);
});

test("un borrador dice que lo es antes de descargarlo", async () => {
  const p = await boton({ id: 3, number: "COT-0003", version: 1, status: "draft" });
  assert.match(p.render(), /Descargar PDF \(borrador\)/);
});

test("si falla la descarga se avisa y el botón vuelve a estar disponible", async () => {
  const p = await boton({ id: 3, number: "COT-0003", version: 1, status: "sent" }, { downloadQuotePdf: new TypeError("Sin conexión") });
  p.render();
  const html = await p.press("Descargar PDF");
  assert.equal(p.avisos[0], "No se pudo descargar la cotización");
  assert.doesNotMatch(html, /disabled/);
});
