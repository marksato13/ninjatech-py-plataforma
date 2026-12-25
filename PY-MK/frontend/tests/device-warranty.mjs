import assert from "node:assert/strict";
import { test } from "node:test";

import { buscarProps, prepararEquipos } from "./soporte/equipos.mjs";

const REFERENCIAS = { clientes: [], sedes: [], consolas: [], personas: [] };

function formulario(inicial) {
  const { pieza } = prepararEquipos();
  const { cambios, fichaDe, FICHA_VACIA } = pieza("datos");
  const original = inicial ? fichaDe(inicial) : FICHA_VACIA;
  let ficha = original;
  const arbol = () => pieza("formulario").FormularioEquipo({
    ficha, original, referencias: REFERENCIAS, esAdmin: true, guardando: false, puedeGuardar: true, boton: "Guardar",
    onCambio: (campo, valor) => { ficha = { ...ficha, [campo]: valor }; }, onGuardar() {},
  });
  return {
    fecha: () => buscarProps(arbol(), (n) => n.type === "input" && n.props.name === "warranty_expires_at"),
    quitar: () => buscarProps(arbol(), (n) => n.type === "button" && n.props.children === "Quitar fecha"),
    enviado: () => cambios(original, ficha),
  };
}

test("la garantía es opcional al dar de alta y viaja como día, sin hora", () => {
  const alta = formulario();
  assert.equal(alta.fecha().type, "date");
  assert.equal(alta.fecha().value, "");
  assert.ok(!alta.fecha().required);
  assert.equal(alta.quitar(), undefined);
  alta.fecha().onChange({ target: { value: "2028-02-29" } });
  assert.deepEqual(alta.enviado(), { warranty_expires_at: "2028-02-29" });
});

test("editar conserva y renueva el día; quitarla envía null", () => {
  const edicion = formulario({ id: 17, hostname: "Equipo 17", status: "active", warranty_expires_at: "2026-01-01" });
  assert.equal(edicion.fecha().value, "2026-01-01");
  assert.deepEqual(edicion.enviado(), {});
  edicion.fecha().onChange({ target: { value: "2027-01-01" } });
  assert.deepEqual(edicion.enviado(), { warranty_expires_at: "2027-01-01" });
  edicion.quitar().onClick();
  assert.equal(edicion.fecha().value, "");
  assert.deepEqual(edicion.enviado(), { warranty_expires_at: null });
});

test("la tarjeta muestra el día exacto y nada si no hay garantía", () => {
  const equipo = { id: 17, hostname: "Equipo 17", status: "active" };
  assert.match(prepararEquipos({ equipos: [{ ...equipo, warranty_expires_at: "2028-02-29" }] }).html(),
    /<time dateTime="2028-02-29">29\/02\/2028<\/time>/);
  assert.doesNotMatch(prepararEquipos({ equipos: [equipo] }).html(), /Garantía hasta/);
});
