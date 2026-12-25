import assert from "node:assert/strict";
import { test } from "node:test";

import { buscarProps, prepararEquipos } from "./soporte/equipos.mjs";

const clientes = [{ id: 3, company_name: "Cliente Uno" }];
const sedes = [{ id: 5, client_id: 3, name: "Central", status: "active" }, { id: 6, client_id: 3, name: "Cerrada", status: "inactive" }];
const personas = [
  { id: 7, full_name: "Persona Siete", role_code: "admin", is_active: true },
  { id: 8, full_name: "Persona Ocho", role_code: "collaborator", is_active: false },
  { id: 9, full_name: "Persona Nueve", role_code: "client", is_active: true },
];
const equipo = { id: 1, hostname: "sw-01", status: "active", site_id: 5, device_type: "switch", responsible_user_id: 8 };

test("cada tarjeta dice el cliente y la sede a los que pertenece", () => {
  const html = prepararEquipos({ equipos: [equipo, { id: 2, hostname: "suelto", status: "active" }], clientes, sedes, personas }).html();
  assert.match(html, /Cliente<\/span><span>Cliente Uno/);
  assert.match(html, /Sede<\/span><span>Central/);
  assert.match(html, /Sin cliente/);
});

test("un valor desconocido se muestra tal cual y no rompe la pantalla", () => {
  const html = prepararEquipos({ equipos: [{ ...equipo, criticality: "altisima", data_classification: "rara", device_type: "nas", status: "up" }] }).html();
  assert.match(html, /Criticidad: altisima/);
  assert.match(html, /Datos: rara/);
  assert.match(html, /<h3>nas<\/h3>/);
});

test("«Retirar» solo lo ve el superadministrador y desaparece en un equipo dado de baja", () => {
  const html = (role, status) => prepararEquipos({ equipos: [{ ...equipo, status }], role }).html();
  assert.match(html("super_admin", "active"), /aria-label="Retirar sw-01"/);
  assert.doesNotMatch(html("admin", "active"), /Retirar sw-01/);
  for (const baja of ["retired", "decommissioned", "inactive"]) assert.doesNotMatch(html("super_admin", baja), /Retirar sw-01/);
});

test("un corte al refrescar conserva el inventario; perder el acceso lo retira", () => {
  const { ApiError } = prepararEquipos();
  const corte = prepararEquipos({ equipos: [equipo], error: new Error("Sin conexión") }).html();
  assert.match(corte, /sw-01/);
  assert.match(corte, /últimos datos recibidos/);
  assert.doesNotMatch(prepararEquipos({ equipos: [equipo], error: new ApiError("No", 403) }).html(), /sw-01/);
});

test("se puede llegar con un equipo ya buscado", () => {
  const html = prepararEquipos({ equipos: [equipo, { ...equipo, id: 2, hostname: "fw-09" }], buscar: "FW-0" }).html();
  assert.match(html, /fw-09/);
  assert.doesNotMatch(html, /sw-01/);
});

test("solo viaja lo que cambió, con sus tipos", () => {
  const { cambios, fichaDe } = prepararEquipos().pieza("datos");
  const antes = fichaDe(equipo);
  assert.deepEqual(cambios(antes, { ...antes, hostname: " sw-01 " }), {});
  assert.deepEqual(cambios(antes, { ...antes, site_id: "", responsible_user_id: "7", vendor: " Cisco " }),
    { site_id: null, responsible_user_id: 7, vendor: "Cisco" });
});

function campo(nombre, { original = equipo, esAdmin = true } = {}) {
  const { pieza } = prepararEquipos();
  const ficha = pieza("datos").fichaDe(original);
  const arbol = pieza("formulario").FormularioEquipo({
    ficha, original: ficha, referencias: { clientes, sedes, consolas: [], personas }, esAdmin, guardando: false,
    puedeGuardar: true, boton: "Guardar", onCambio() {}, onGuardar() {},
  });
  const props = buscarProps(arbol, (n) => n.props.name === nombre);
  const opciones = [];
  (function recorrer(nodo) {
    if (Array.isArray(nodo)) return nodo.forEach(recorrer);
    if (!nodo?.props) return undefined;
    if (nodo.type === "option") return opciones.push(nodo.props);
    return recorrer(nodo.props.children);
  })(props?.children);
  return { props, opciones: opciones.map((o) => String(o.value)), vacia: opciones.find((o) => o.value === "") };
}

test("la sede se elige entre las activas y un colaborador no puede dejarlo suelto", () => {
  assert.deepEqual(campo("site_id").opciones, ["", "5"]);
  assert.deepEqual(campo("site_id", { original: { ...equipo, site_id: 6 } }).opciones, ["", "5", "6"]);
  assert.equal(campo("site_id").vacia.disabled, false);
  assert.equal(campo("site_id", { esAdmin: false }).vacia.disabled, true);
});

test("lo guardado sigue en su lista aunque ya no se ofrezca", () => {
  assert.deepEqual(campo("responsible_user_id").opciones, ["", "7", "8"]);
  assert.equal(campo("responsible_user_id", { esAdmin: false }).props, undefined);
  assert.ok(campo("status", { original: { ...equipo, status: "up" } }).opciones.includes("up"));
  assert.ok(!campo("status").opciones.includes("retired"));
  const baja = { ...equipo, status: "retired" };
  assert.equal(campo("status", { original: baja, esAdmin: false }).props.disabled, true);
  assert.equal(campo("status", { original: baja }).props.disabled, false);
});
