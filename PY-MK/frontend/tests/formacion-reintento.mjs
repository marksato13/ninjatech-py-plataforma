// D-08: en Formación, cada aviso de fallo reintenta solo la consulta que falló, nunca
// pide recargar la página, y lo escrito se conserva mientras se reintenta.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, montar } from "./soporte/pantalla.mjs";

const corte = () => new TypeError("Failed to fetch");
const reales = ["components/ordenes/estado-detalle"];

const progreso = {
  points: 40, can_promote: false, next_level: null, achievements: [], reviews: [], history: [],
  level: { numero: 2, nombre: "Aprendiz", descripcion: "Ya resuelves tareas solo." },
};
const miNivel = (fallan) => montar("components/formacion/mi-nivel.tsx", {
  exportar: "MiNivel",
  api: { getMiProgreso: progreso, getNiveles: [] },
  fixtures: { "@/components/formacion/requisitos-nivel": { RequisitosNivel: () => null } },
  reales, fallan,
});

test("Mi nivel: un corte se reintenta sin recargar la página y solo repite el progreso", async () => {
  const p = await miNivel({ getMiProgreso: corte() });
  let html = p.render();
  assert.match(html, /role="alert"/);
  assert.match(html, /No se pudo cargar tu nivel por un problema de conexión/);
  assert.doesNotMatch(html, /Recarga la página/);
  p.failures.clear();
  p.calls.length = 0;
  html = await p.press("Reintentar");
  assert.deepEqual(p.calls, ["getMiProgreso"]);
  assert.match(html, /Aprendiz/);
  assert.doesNotMatch(html, /role="alert"/);
});

test("Mi nivel: sin acceso o sin sesión no ofrece reintentar", async () => {
  for (const [status, texto] of [[403, /no está disponible para tu cuenta/], [401, /Tu sesión terminó/]]) {
    const html = (await miNivel({ getMiProgreso: new ApiError("No", status) })).render();
    assert.match(html, texto);
    assert.doesNotMatch(html, /Reintentar/);
  }
});

const niveles = (fallan) => montar("components/formacion/niveles-equipo.tsx", {
  exportar: "NivelesEquipo",
  props: { puedeCorregir: false },
  api: { getProgresoEquipo: [], getTareasPorValidar: [], getNiveles: [] },
  fixtures: { "@/components/formacion/requisitos-nivel": { RequisitosNivel: () => null } },
  reales, fallan,
});

test("Niveles del equipo: dice qué falló y reintenta solo eso", async () => {
  const p = await niveles({ getTareasPorValidar: corte() });
  let html = p.render();
  assert.match(html, /No se pudo cargar las tareas por validar\./);
  assert.doesNotMatch(html, /nivel del equipo|los niveles/);
  p.failures.clear();
  p.calls.length = 0;
  html = await p.press("Reintentar");
  assert.deepEqual(p.calls, ["getTareasPorValidar"]);
  assert.match(html, /No hay tareas por validar/);
  assert.doesNotMatch(html, /role="alert"/);
});

test("Niveles del equipo: con dos fallos repite los dos, y un rechazo no se reintenta", async () => {
  const p = await niveles({ getTareasPorValidar: corte(), getNiveles: corte() });
  assert.match(p.render(), /No se pudo cargar las tareas por validar y los niveles\./);
  p.calls.length = 0;
  await p.press("Reintentar");
  assert.deepEqual(p.calls.sort(), ["getNiveles", "getTareasPorValidar"]);

  const rechazo = (await niveles({ getProgresoEquipo: new ApiError("No", 403) })).render();
  assert.match(rechazo, /No se pudo cargar el nivel del equipo\. No tienes acceso o tu sesión terminó\./);
  assert.doesNotMatch(rechazo, /Reintentar/);
});

test("Rutas relacionadas: si fallan, se reintentan desde la ficha de la tecnología", async () => {
  const p = await montar("components/formacion/tecnologia-panel.tsx", {
    exportar: "TechnologyPanel",
    props: { brand: { slug: "fortinet", nombre: "Fortinet", aliases: [] }, category: "Redes", onClose() {} },
    api: { getPlanes: [{ slug: "nse-4", name: "Fortinet NSE 4", vendor: "Fortinet" }] },
    fixtures: { "@/lib/tecnologias-info": { FICHAS: {}, TECHNOLOGY_LINES: {} } },
    reales: ["lib/marcas"],
    fallan: { getPlanes: corte() },
  });
  let html = p.render();
  assert.match(html, /role="alert"[^]*No se pudieron cargar las rutas/);
  p.failures.clear();
  p.calls.length = 0;
  html = await p.press("Reintentar");
  assert.deepEqual(p.calls, ["getPlanes"]);
  assert.match(html, /Fortinet NSE 4/);
  assert.doesNotMatch(html, /No se pudieron cargar las rutas/);
});

test("Mis certificaciones: lo escrito en el registro se conserva si falla la lista y se reintenta", async () => {
  const p = await montar("components/formacion/mis-certificaciones.tsx", {
    exportar: "MisCertificaciones",
    props: { userId: 7, canWrite: true },
    api: { getUserCertifications: [] },
    fixtures: { "./credencial": { Credencial: () => null } },
    reales: ["components/formacion/utils"],
  });
  // Sin certificaciones, el botón está en el aviso de vacío: se abre el formulario desde ahí.
  await p.press("Registrar certificación");
  p.type("Fortinet", "Fortinet Inc.");
  p.type("Fortinet NSE 4 Network Security Professional", "NSE 4");

  p.failures.set("getUserCertifications", corte());
  let html = await p.refresh();
  assert.match(html, /No se pudieron cargar tus certificaciones/);
  p.failures.clear();
  html = await p.press("Reintentar");
  assert.doesNotMatch(html, /role="alert"/);
  assert.match(html, /value="NSE 4"/);
  assert.match(html, /value="Fortinet Inc\."/);
});
