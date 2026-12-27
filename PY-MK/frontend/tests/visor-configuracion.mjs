// D-20: Visor de configuración de equipos. Un archivo vacío, demasiado grande o ilegible
// explica su motivo, y el contenido del archivo no se registra en la consola ni sale del
// navegador salvo que se pida guardarlo. Todas las configuraciones son inventadas.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { montar } from "./soporte/pantalla.mjs";

const CISCO = `hostname SW-DEMO
!
vlan 10
 name OFICINA
!
interface GigabitEthernet0/1
 description Enlace de prueba
 switchport mode access
 switchport access vlan 10
!
interface Vlan10
 ip address 10.10.10.1 255.255.255.0
!
ip route 0.0.0.0 0.0.0.0 10.10.10.254
enable password clave-inventada
`;
const MIKROTIK = "/interface bridge\nadd name=bridge-demo\n/ip address\nadd address=192.168.88.1/24 interface=bridge-demo\n";

function preparar(api = {}) {
  return montar("components/devices/config-visualizer.tsx", {
    api: { saveDeviceConfig: { id: 1 }, deduceConnections: [], createConnection: null, ...api },
    reales: ["components/devices/config-visualizer", "components/devices/carga-config", "components/devices/lectura-config",
      "components/devices/resultado-config", "components/devices/conexiones-deducidas", "lib/config-parser"],
    fixtures: { "@/lib/alerts": { notifyError() {}, notifySuccess() {}, notifyWarning() {} }, "@/lib/topology-export": {} },
    exportar: "ConfigVisualizer",
    props: { devices: [{ id: 7, hostname: "SW-DEMO" }], clientId: 3 },
  });
}

async function subir(p, contenido, nombre = "running-config.txt") {
  // Un texto se convierte en archivo; un objeto con `size` y `text()` hace de archivo simulado.
  const archivo = typeof contenido === "string" ? new File([contenido], nombre, { type: "text/plain" }) : contenido;
  await p.cambiar("Archivo de configuración", { target: { files: [archivo], value: nombre } });
  await new Promise((r) => setTimeout(r, 5));
  return p.render();
}

test("una configuración Cisco inventada se lee y se resume", async () => {
  const p = await preparar();
  const html = await subir(p, CISCO);
  assert.match(html, /GigabitEthernet0\/1/);
  assert.match(html, /10\.10\.10\.1 \/ 255\.255\.255\.0/);
  assert.match(html, /VLAN 10: OFICINA/);
  assert.match(html, /0\.0\.0\.0\/0\.0\.0\.0 → 10\.10\.10\.254/);
  assert.match(html, /Alertas de higiene/);
  assert.deepEqual(p.calls, [], "leer no llama a la API");
});

for (const [caso, contenido, motivo] of [
  ["vacío", "", /está vacío/],
  ["solo con espacios", "   \n\n  ", /está vacío/],
  ["ilegible (binario)", "\u0000\u0001\u0002hostname", /no parece un archivo de texto/],
  ["con un byte ilegible", new File(["hostname DEMO\ninterface Prueba", new Uint8Array([255]), "\n"], "demo.txt"), /no parece un archivo de texto/],
  ["de otro fabricante", MIKROTIK, /MikroTik.*solo se lee Cisco IOS/],
]) {
  test(`un archivo ${caso} explica su motivo`, async () => {
    const p = await preparar();
    const html = await subir(p, contenido);
    assert.match(html, motivo);
    assert.match(html, /role="alert"/);
    assert.doesNotMatch(html, /Interfaces/);
  });
}

test("un archivo demasiado grande se rechaza sin leerlo, con su motivo", async () => {
  const p = await preparar();
  let leido = false;
  const enorme = { name: "enorme.txt", size: 5 * 1024 * 1024, text: async () => { leido = true; return CISCO; } };
  const html = await subir(p, enorme);
  assert.match(html, /pesa más de 1 MB/);
  assert.equal(leido, false);
});

test("si el navegador no puede leer el archivo, se dice qué hacer", async () => {
  const p = await preparar();
  const roto = { name: "roto.txt", size: 10, text: async () => { throw new Error("NotReadableError"); } };
  assert.match(await subir(p, roto), /No se pudo leer el archivo\. Vuelve a elegirlo/);
});

test("las filas repetidas no exponen datos del archivo en las claves de React", async () => {
  // En desarrollo React escribe las claves repetidas en la consola del navegador.
  const runtime = await import("react/jsx-runtime");
  const claves = { div: [], li: [] };
  function capturar(tipo, props, key) {
    if (key != null && (tipo === "div" || tipo === "li")) claves[tipo].push(String(key));
    return runtime.jsx(tipo, props, key);
  }
  const resultado = {
    interfaces: [{ name: "DemoDuplicada" }, { name: "DemoDuplicada" }],
    vlans: [{ id: 303 }, { id: 303 }], staticRoutes: [], warnings: [],
  };
  await montar("components/devices/resultado-config.tsx", {
    api: {}, exportar: "ResultadoConfiguracion", props: { resultado, conDispositivo: false },
    fixtures: {
      "@/lib/config-parser": { hygieneAlerts: () => [], summarizeConfig: () => "Equipo de prueba" },
      "react/jsx-runtime": { ...runtime, jsx: capturar, jsxs: capturar },
    },
  });
  for (const filas of Object.values(claves)) {
    assert.equal(new Set(filas).size, 2);
    assert.doesNotMatch(filas.join(" "), /DemoDuplicada|303/);
  }
});

test("el contenido del archivo no se registra en la consola", async () => {
  const original = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug };
  const registrado = [];
  for (const k of Object.keys(original)) console[k] = (...args) => registrado.push(args.join(" "));
  try {
    const p = await preparar();
    await subir(p, CISCO);
    await subir(p, "\u0000basura");
    await subir(p, MIKROTIK);
  } finally {
    Object.assign(console, original);
  }
  assert.ok(!registrado.some((linea) => /clave-inventada|SW-DEMO|bridge-demo/.test(linea)), registrado.join("\n"));
  // Y ninguna pieza del visor ni del lector escribe en la consola.
  const fuentes = [
    ...["config-visualizer.tsx", "carga-config.tsx", "lectura-config.ts", "resultado-config.tsx", "conexiones-deducidas.tsx"].map((f) => `../src/components/devices/${f}`),
    ...readdirSync(new URL("../src/lib/config-parser/", import.meta.url)).map((f) => `../src/lib/config-parser/${f}`),
  ];
  for (const f of fuentes) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /console\./, f);
});

test("el texto original solo se envía si se marca guardarlo", async () => {
  const p = await preparar();
  await subir(p, CISCO);
  p.type("Dispositivo asociado (opcional para solo visualizar)", "7");
  await p.press("Guardar en el dispositivo");
  let [, [enviado]] = p.llamadas.findLast(([n]) => n === "saveDeviceConfig");
  assert.equal(enviado.raw_config, null);
  assert.equal(enviado.device_id, 7);
  const casilla = p.fields.get("Guardar también el archivo original (texto sin procesar)");
  casilla({ target: { checked: true } });
  p.render();
  await p.press("Guardar en el dispositivo");
  [, [enviado]] = p.llamadas.findLast(([n]) => n === "saveDeviceConfig");
  assert.equal(enviado.raw_config, CISCO);
});
