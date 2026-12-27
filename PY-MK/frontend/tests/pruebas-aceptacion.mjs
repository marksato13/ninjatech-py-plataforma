// D-16: Pruebas de aceptación. Describe el comportamiento de la pantalla antes de separarla:
// crear, editar, ordenar, aprobar, observar, quitar y un fallo al guardar que conserva el
// borrador. Las mutaciones se ejecutan de verdad contra una API falsa con estado.
import assert from "node:assert/strict";
import { test } from "node:test";
import { montar } from "./soporte/pantalla.mjs";

const corte = () => new TypeError("Failed to fetch");
const caso = (id, extra = {}) => ({
  id, project_id: 317, position: id, title: `Caso ${id}`, steps: `Paso del caso ${id}`, expected: `Resultado ${id}`,
  status: "pendiente", client_note: null, decided_at: null, requirement_codes: [], ...extra,
});

/** Una API falsa que guarda los casos y devuelve la vista entera, como el servidor. */
function servidor({ manage = true, decide = false, casos = [caso(1), caso(2)] } = {}) {
  let lista = casos.map((c) => ({ ...c }));
  const vista = () => {
    const ordenados = [...lista].sort((a, b) => a.position - b.position || a.id - b.id);
    const cuenta = (estado) => lista.filter((c) => c.status === estado).length;
    return {
      project_id: 317, can_manage: manage, can_decide: decide, cases: ordenados,
      summary: { total: lista.length, aprobado: cuenta("aprobado"), pendiente: cuenta("pendiente"), observado: cuenta("observado"), ready_for_signoff: lista.length > 0 && cuenta("aprobado") === lista.length },
    };
  };
  return {
    lista: () => lista,
    api: {
      getAcceptanceCases: vista,
      getAcceptanceCoverage: { version_number: null, version_status: null, items: [], uncovered: 0 },
      createAcceptanceCase: (_p, form) => { lista.push(caso(lista.length + 10, { ...form, position: 99 })); return vista(); },
      updateAcceptanceCase: (id, cambio) => {
        lista = lista.map((c) => (c.id === id ? { ...c, ...cambio, status: cambio.title && c.status === "observado" ? "pendiente" : c.status } : c));
        return vista();
      },
      updateAcceptanceCaseRequirements: () => vista(),
      deleteAcceptanceCase: (id) => { lista = lista.filter((c) => c.id !== id); return vista(); },
      decideAcceptanceCase: (id, { decision, note }) => {
        lista = lista.map((c) => (c.id === id ? { ...c, status: decision, client_note: note, decided_at: "2026-12-26T02:00:00" } : c));
        return vista();
      },
      prepararActa: { id: 1 },
    },
  };
}

async function preparar({ modo = "equipo", rol = "admin", fallan = {}, ...opciones } = {}) {
  const srv = servidor(opciones);
  const avisos = [];
  const p = await montar("components/uat/pruebas-aceptacion.tsx", {
    api: srv.api,
    reales: ["components/uat", "components/portal/etiquetas"],
    fixtures: {
      "@/lib/auth": { getStoredUser: () => ({ id: 1, role: rol }) },
      "@/lib/alerts": {
        notifyError: (t, d) => avisos.push(["error", t, d]), notifySuccess: (t) => avisos.push(["ok", t]), notifyWarning: (t) => avisos.push(["aviso", t]),
        confirmApprove: async () => true, confirmDelete: async () => true, askReason: async () => "Al guardar sale un error",
      },
    },
    exportar: "PruebasAceptacion",
    props: { projectId: 317, modo },
    fallan,
    mutaciones: true,
  });
  return { ...p, srv, avisos };
}

test("el equipo crea un caso con título, pasos y resultado esperado", async () => {
  const p = await preparar();
  await p.press("Añadir caso");
  p.type("Título del caso", "Registrar una venta");
  p.type("Pasos", "1. Entra a Ventas");
  p.type("Resultado esperado", "La venta aparece en la lista");
  await p.enviar("Añadir caso");
  await p.esperar();
  const [, [, enviado]] = p.llamadas.find(([n]) => n === "createAcceptanceCase");
  assert.deepEqual(enviado, { title: "Registrar una venta", steps: "1. Entra a Ventas", expected: "La venta aparece en la lista" });
  assert.deepEqual(p.avisos.at(-1), ["ok", "Caso añadido"]);
  assert.match(await p.refresh(), /Registrar una venta/);
});

test("el equipo edita un caso pendiente", async () => {
  const p = await preparar();
  // «Editar» del primer caso.
  await p.press("Editar");
  p.type("Título del caso", "Caso 1 corregido");
  await p.enviar("Guardar cambios");
  await p.esperar();
  const [, [id, cambio]] = p.llamadas.find(([n]) => n === "updateAcceptanceCase");
  assert.equal(id, 1);
  assert.equal(cambio.title, "Caso 1 corregido");
  assert.match(await p.refresh(), /Caso 1 corregido/);
});

test("el equipo ordena los casos: bajar el primero lo deja segundo", async () => {
  const p = await preparar();
  await p.press("Bajar «Caso 1»");
  await p.esperar();
  assert.match(await p.refresh(), /Caso 2.*Caso 1/s);
  assert.ok(p.buttons.get("Subir «Caso 2»").disabled);
});

test("el cliente aprueba un caso", async () => {
  const p = await preparar({ modo: "cliente", manage: false, decide: true });
  // «Funciona» del primer caso.
  await p.press("Funciona");
  await p.esperar();
  const [, [id, decision]] = p.llamadas.find(([n]) => n === "decideAcceptanceCase");
  assert.equal(id, 1);
  assert.deepEqual(decision, { decision: "aprobado", note: null });
  assert.match(await p.refresh(), /Aprobado · 25 dic/);
});

test("el cliente observa un caso con su motivo", async () => {
  const p = await preparar({ modo: "cliente", manage: false, decide: true });
  await p.press("Observar");
  await p.esperar();
  const [, [, decision]] = p.llamadas.find(([n]) => n === "decideAcceptanceCase");
  assert.deepEqual(decision, { decision: "observado", note: "Al guardar sale un error" });
  assert.match(await p.refresh(), /«Al guardar sale un error»/);
});

test("si falla el guardado, el formulario sigue abierto con lo escrito", async () => {
  const p = await preparar({ fallan: { createAcceptanceCase: corte() } });
  await p.press("Añadir caso");
  p.type("Título del caso", "Registrar una venta");
  p.type("Pasos", "1. Entra a Ventas");
  p.type("Resultado esperado", "La venta aparece");
  await p.enviar("Añadir caso");
  const html = await p.esperar();
  assert.equal(p.avisos.at(-1)[1], "No se pudo guardar el caso");
  assert.match(html, /<dialog[^>]*title="Nuevo caso de prueba"/);
  assert.match(html, /value="Registrar una venta"/);
  assert.match(html, /1\. Entra a Ventas/);
});

test("un admin quita un caso pendiente y nadie quita uno aprobado", async () => {
  const p = await preparar({ casos: [caso(1), caso(2, { status: "aprobado" })] });
  // Solo hay un «Quitar»: el del caso pendiente.
  assert.equal((p.render().match(/> Quitar</g) ?? []).length, 1);
  await p.press("Quitar");
  await p.esperar();
  assert.doesNotMatch(await p.refresh(), /Caso 1</);
});

test("el cliente no ve las acciones del equipo y el equipo no decide", async () => {
  const cliente = await preparar({ modo: "cliente", manage: false, decide: true });
  for (const a of ["Añadir caso", "Editar", "Bajar «Caso 1»", "Quitar"]) assert.ok(!cliente.buttons.has(a), `sobra «${a}»`);
  const equipo = await preparar();
  assert.ok(!equipo.buttons.has("Funciona"));
});

test("cada campo del caso tiene su etiqueta visible", async () => {
  const p = await preparar();
  const html = await p.press("Añadir caso");
  for (const nombre of ["Título del caso", "Pasos", "Resultado esperado"]) assert.ok(p.fields.has(nombre), `falta «${nombre}»`);
  assert.doesNotMatch(html, /aria-label="(Título del caso|Pasos|Resultado esperado)"/);
  assert.match(html, /<label>Título del caso<input/);
});

test("ningún estilo fijo queda en línea: solo el ancho de la barra", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const carpeta = new URL("../src/components/uat/", import.meta.url);
  const enLinea = readdirSync(carpeta).filter((f) => f.endsWith(".tsx"))
    .flatMap((f) => readFileSync(new URL(f, carpeta), "utf8").split("\n").filter((linea) => linea.includes("style={{")).map((linea) => `${f}: ${linea.trim()}`));
  assert.deepEqual(enLinea, ["resumen.tsx: <div className={s.relleno} style={{ width: `${pct}%` }} />"]);
});
