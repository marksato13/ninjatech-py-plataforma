// D-22: Ficha de una consola en piezas. Cada bloque (resumen, equipos, revisiones y
// responsable) tiene su consulta: si cae, lo dice, ofrece reintentar y no muestra ceros.
// El aviso de datos simulados se conserva. Todos los datos son inventados.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ApiError, montar } from "./soporte/pantalla.mjs";

const CONSOLA = {
  id: 9, name: "Wazuh inventado", connector_type: "Wazuh", status: "active", base_url: "https://wazuh.example.test",
  environment: "lab", license_type: "Comunidad", license_expires_at: null, responsible_user_id: 4, is_license_expired: false,
};
const EQUIPOS = [
  { id: 1, hostname: "fw-inventado-01", device_type: "firewall", ip_address: "192.0.2.10", asset_tag: "A-1", status: "active" },
  { id: 2, hostname: "sw-inventado-02", device_type: "switch", ip_address: null, asset_tag: null, status: "pending_review" },
  { id: 3, hostname: "ap-inventado-03", device_type: "ap", ip_address: null, asset_tag: null, status: "retired" },
];
const REVISIONES = [{ id: 21, status: "scheduled", reviewer_user_id: 4, scheduled_at: "2026-12-30", executed_at: null }];
const USUARIOS = [{ id: 4, full_name: "Ana Inventada" }, { id: 5, full_name: "Beto Ficticio" }];
const CORTE = new Error("Failed to fetch");

function preparar({ esAdmin = true, fallan = {}, api = {} } = {}) {
  return montar("components/integraciones/ficha/ficha-consola.tsx", {
    api: { getIntegration: CONSOLA, getDevices: EQUIPOS, getSecurityReviews: REVISIONES, getUsers: USUARIOS, updateIntegration: (id, body) => ({ ...CONSOLA, ...body }), ...api },
    reales: ["components/integraciones/ficha", "components/ui/aviso-simulado", "components/ordenes/estado-detalle", "lib/consolas", "lib/labels", "lib/role-utils"],
    fixtures: { "@/lib/alerts": { notifyError() {}, notifySuccess() {} } },
    fallan,
    exportar: "FichaConsola",
    props: { integrationId: 9, esAdmin },
  });
}

const sinEtiquetas = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("con todo cargado, la ficha resume y conserva el aviso de datos simulados", async () => {
  const p = await preparar();
  const texto = sinEtiquetas(p.render());
  assert.match(texto, /Datos simulados\. El estado y los datos recogidos de esta consola son de ejemplo/);
  assert.match(texto, /Equipos activos 1 3 en total/);
  assert.match(texto, /Pendientes de revisión 1 1 retirado/);
  assert.match(texto, /Revisiones 1 Ninguna ejecutada/);
  assert.match(texto, /Esta consola tiene revisiones, pero ninguna ejecutada/);
  assert.match(texto, /fw-inventado-01/);
  assert.match(texto, /Ana Inventada/);
});

test("si caen los equipos, sus cifras no son ceros y el bloque ofrece reintentar", async () => {
  const p = await preparar({ fallan: { getDevices: CORTE } });
  let texto = sinEtiquetas(p.render());
  assert.match(texto, /Equipos activos — No se pudo cargar/);
  assert.match(texto, /Pendientes de revisión — No se pudo cargar/);
  assert.doesNotMatch(texto, /Equipos activos 0|0 en total|0 equipos/);
  assert.match(texto, /No se pudieron cargar los equipos\./);
  // El resto de la ficha sigue a la vista.
  assert.match(texto, /Revisiones 1 Ninguna ejecutada/);
  assert.match(texto, /Datos simulados\./);

  p.failures.delete("getDevices");
  await p.press("Reintentar los equipos");
  texto = sinEtiquetas(await p.refresh());
  assert.match(texto, /Equipos activos 1 3 en total/);
  assert.doesNotMatch(texto, /No se pudieron cargar los equipos/);
});

test("si caen las revisiones, no se dice que no hay ninguna ni se muestra un cero", async () => {
  const p = await preparar({ fallan: { getSecurityReviews: CORTE } });
  const texto = sinEtiquetas(p.render());
  assert.match(texto, /Revisiones — No se pudo cargar/);
  assert.match(texto, /No se pudieron cargar las revisiones\./);
  assert.doesNotMatch(texto, /todavía no tiene revisiones|ninguna ejecutada|No hay revisiones asociadas|0 revisiones/);
  assert.ok(p.buttons.has("Reintentar las revisiones"));
  assert.match(texto, /Equipos activos 1/);
});

test("sin permiso para un bloque no se ofrece reintentar: daría lo mismo", async () => {
  const p = await preparar({ fallan: { getDevices: new ApiError("Prohibido", 403) } });
  const texto = sinEtiquetas(p.render());
  assert.match(texto, /No tienes acceso a los equipos\./);
  assert.ok(!p.buttons.has("Reintentar los equipos"));
});

test("si cae la consola por un corte, se puede reintentar; si no existe, se dice", async () => {
  const corte = await preparar({ fallan: { getIntegration: CORTE } });
  assert.match(corte.render(), /No se pudo cargar la consola\./);
  corte.failures.delete("getIntegration");
  await corte.press("Reintentar");
  assert.match(sinEtiquetas(await corte.refresh()), /Wazuh inventado/);

  const falta = await preparar({ fallan: { getIntegration: new ApiError("No encontrada", 404) } });
  const html = falta.render();
  assert.match(html, /No existe esta consola o no tienes acceso a ella\./);
  assert.ok(!falta.buttons.has("Reintentar"));
});

test("si no carga el equipo, el responsable queda bloqueado y se puede reintentar", async () => {
  const p = await preparar({ fallan: { getUsers: CORTE } });
  const html = p.render();
  assert.match(html, /<select disabled=""[^>]*><option value="">No se pudo cargar el equipo/);
  assert.match(sinEtiquetas(html), /No se pudieron cargar los miembros del equipo\./);
  p.failures.delete("getUsers");
  await p.press("Reintentar los miembros del equipo");
  assert.match(sinEtiquetas(await p.refresh()), /Beto Ficticio/);
});

test("guardar envía los cambios con los campos por su nombre", async () => {
  const p = await preparar();
  p.type("Nombre", "Wazuh inventado 2");
  p.type("Responsable", "5");
  p.type("Vencimiento de licencia", "");
  await p.enviar("Guardar cambios");
  const [, [id, cuerpo]] = p.llamadas.find(([nombre]) => nombre === "updateIntegration");
  assert.equal(id, 9);
  assert.deepEqual(cuerpo, {
    name: "Wazuh inventado 2", base_url: "https://wazuh.example.test", status: "active", environment: "lab",
    license_type: "Comunidad", license_expires_at: null, responsible_user_id: 5,
  });
});

test("sin administración no se edita ni se pide la lista del equipo", async () => {
  const p = await preparar({ esAdmin: false });
  const html = p.render();
  assert.doesNotMatch(html, /Editar consola/);
  assert.ok(!p.calls.includes("getUsers"));
  assert.match(sinEtiquetas(html), /Usuario 4/);
});

test("las piezas no llevan estilos en línea y la página solo monta la ficha", () => {
  const dir = new URL("../src/components/integraciones/ficha/", import.meta.url);
  for (const pieza of ["ficha-consola", "resumen", "equipos", "revisiones", "edicion", "responsable", "bloque-caido"]) {
    assert.doesNotMatch(readFileSync(new URL(`${pieza}.tsx`, dir), "utf8"), /style=\{/, pieza);
  }
  const pagina = readFileSync(new URL("../src/app/(admin)/dashboard/integrations/[id]/page.tsx", import.meta.url), "utf8");
  assert.match(pagina, /rutaDisponible\("\/dashboard\/integrations"\)/);
  assert.ok(pagina.split("\n").length < 30);
});
