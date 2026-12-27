// D-14: campos con nombre en Revisiones, Soluciones y la postulación. Cada campo tiene una
// etiqueta visible por la que se encuentra, los errores van junto a su campo y lo que se
// envía no cambia.
import assert from "node:assert/strict";
import { test } from "node:test";
import { montar } from "./soporte/pantalla.mjs";

const fixtures = { "@/lib/alerts": { notifyError() {}, notifySuccess() {} } };
const faltan = (p, nombres) => nombres.filter((n) => !p.fields.has(n));

function conBorrador(inicial) {
  let draft = inicial;
  return { get: () => draft, setDraft: (v) => { draft = typeof v === "function" ? v(draft) : v; } };
}

test("Evidencia: nombre y dirección del archivo con etiqueta visible", async () => {
  const b = conBorrador({ file_url: "", filename: "" });
  const p = await montar("components/security-reviews/review-attachments.tsx", {
    api: { createReviewAttachment: null }, fixtures, reales: ["components/security-reviews", "components/portal/etiquetas"], exportar: "ReviewAttachments",
    props: { reviewId: 1, items: [{ id: 1, filename: "captura.png", file_url: "https://example.com/c.png", uploaded_at: "2026-12-26T02:00:00" }], canEdit: true, draft: b.get(), setDraft: b.setDraft, onAdded() {} },
  });
  assert.deepEqual(faltan(p, ["Nombre del archivo", "Dirección del archivo"]), []);
  // La fecha de subida es la de Lima, no el día UTC.
  assert.match(p.render(), /25\/12\/2026|25 dic/);
});

test("Hallazgos: severidad, título, evidencia y recomendación con etiqueta visible", async () => {
  const b = conBorrador({ severity: "high", title: "", evidence_url: "", recommendation: "", create_ticket: false });
  const p = await montar("components/security-reviews/review-findings.tsx", {
    api: {}, fixtures, reales: ["components/security-reviews", "lib/labels"], exportar: "ReviewFindings",
    props: { review: { id: 1, findings: [], recommendations: [] }, tickets: [], ticketsError: false, canEdit: true, requested: null, draft: b.get(), setDraft: b.setDraft, editReview() {} },
  });
  assert.deepEqual(faltan(p, ["Severidad", "Título del hallazgo", "Dirección de la evidencia (opcional)", "Recomendación para corregirlo", "Crear ticket"]), []);
});

test("Hallazgos: el aviso de seguimiento va junto a la recomendación y se marca como error cuando falta", async () => {
  const props = (draft) => ({ review: { id: 1, findings: [], recommendations: [] }, tickets: [], ticketsError: false, canEdit: true, requested: null, draft, setDraft() {}, editReview() {} });
  const p = await montar("components/security-reviews/review-findings.tsx", {
    api: {}, fixtures, reales: ["components/security-reviews", "lib/labels"], exportar: "ReviewFindings",
    props: props({ severity: "critical", title: "Puerto abierto", evidence_url: "", recommendation: "", create_ticket: false }),
  });
  const html = p.render();
  assert.match(html, /aria-describedby="hallazgo-seguimiento"/);
  assert.match(html, /<p id="hallazgo-seguimiento" class="form-error/);
});

test("Recomendaciones: recomendación, responsable y fecha límite con etiqueta visible", async () => {
  const b = conBorrador({ recommendation: "", owner_user_id: "", due_date: "" });
  const p = await montar("components/security-reviews/review-recommendations.tsx", {
    api: {}, fixtures, reales: ["components/security-reviews", "components/ordenes/etiquetas", "lib/labels", "lib/role-utils"], exportar: "ReviewRecommendations",
    props: { reviewId: 1, items: [], users: [{ id: 1, full_name: "Ana Torres" }], canEdit: true, userName: () => "Ana", draft: b.get(), setDraft: b.setDraft, onAdded() {} },
  });
  assert.deepEqual(faltan(p, ["Recomendación", "Responsable", "Fecha límite"]), []);
});

const solucion = { id: 3, name: "Tiendas en línea", description: null, is_active: true, projects: [], prospects: [] };
const muchos = Array.from({ length: 9 }, (_, i) => ({ id: i + 1, name: `Proyecto ${i + 1}`, client_id: null, contact_name: `Persona ${i + 1}`, company_name: null }));
const solFixtures = { ...fixtures, "@/components/commercial/access": { useCommercialAccess: () => ({ canRead: () => false }) } };

test("Soluciones: los diálogos nombran cada campo, también la búsqueda", async () => {
  const nueva = await montar("components/soluciones/dialogos.tsx", { api: {}, fixtures: solFixtures, reales: ["components/soluciones"], exportar: "DialogoSolucion", props: { onClose() {} } });
  assert.deepEqual(faltan(nueva, ["Nombre *", "Qué resuelve (opcional)"]), []);
  const posible = await montar("components/soluciones/dialogos.tsx", { api: {}, fixtures: solFixtures, reales: ["components/soluciones"], exportar: "DialogoPosible", props: { solucion, onClose() {} } });
  assert.deepEqual(faltan(posible, ["Nombre de la persona *", "Empresa (opcional)", "Correo", "Teléfono", "Qué necesita (opcional)"]), []);
  // Sin correo ni teléfono, el aviso queda unido a esos dos campos.
  assert.equal((posible.render().match(/aria-describedby="posible-contacto"/g) ?? []).length, 2);
  const elegir = await montar("components/soluciones/dialogos.tsx", {
    api: { getProjects: muchos, getLeads: muchos, getClients: [] }, fixtures: solFixtures, reales: ["components/soluciones"], exportar: "DialogoElegir", props: { solucion, onClose() {} },
  });
  assert.deepEqual(faltan(elegir, ["Buscar en proyectos", "Buscar en posibles clientes"]), []);
});

// ── Postulación ──
const postulacion = "components/public/job-application-form.tsx";

test("Postulación: cada campo se encuentra por su etiqueta y se rellena con el teclado", async () => {
  const p = await montar(postulacion, { api: {}, fixtures, reales: ["components/public"], exportar: "JobApplicationForm" });
  assert.deepEqual(faltan(p, ["Nombre completo", "Correo", "Rol o cargo que te interesa", "Resumen de habilidades y experiencia"]), []);
  const html = p.render();
  assert.doesNotMatch(html, /placeholder=/);
  assert.match(html, /<button[^>]*type="submit"/);
});

test("Postulación: sin enviar nada, cada error va junto a su campo", async () => {
  const { validarPostulacion, enviarPostulacion } = await cargarPostulacion();
  const errores = validarPostulacion({ full_name: "A", email: "ana@", desired_role: " ", skills_summary: "web" });
  assert.deepEqual(Object.keys(errores).sort(), ["desired_role", "email", "full_name", "skills_summary"]);
  let llamado = false;
  const r = await enviarPostulacion({ full_name: "", email: "", desired_role: "", skills_summary: "" }, async () => { llamado = true; });
  assert.equal(llamado, false);
  assert.match(r.errores.email, /correo válido/);
});

test("Postulación: lo enviado no cambia", async () => {
  const { enviarPostulacion } = await cargarPostulacion();
  let enviado;
  const datos = { full_name: "Ana Torres", email: "ana@example.com", desired_role: "Soporte", skills_summary: "Redes y Linux" };
  const r = await enviarPostulacion(datos, async (url, init) => { enviado = { url, init }; return { ok: true, status: 201 }; });
  assert.match(enviado.url, /\/job-applications\/$/);
  assert.equal(enviado.init.method, "POST");
  assert.equal(enviado.init.body, JSON.stringify({ full_name: "Ana Torres", email: "ana@example.com", desired_role: "Soporte", skills_summary: "Redes y Linux" }));
  assert.equal(r.estado.tipo, "ok");
});

test("Postulación: un 422 del servidor marca el campo, y un corte no lo culpa a la persona", async () => {
  const { enviarPostulacion } = await cargarPostulacion();
  const datos = { full_name: "Ana Torres", email: "ana@example.com", desired_role: "Soporte", skills_summary: "Redes y Linux" };
  const r = await enviarPostulacion(datos, async () => ({ ok: false, status: 422, json: async () => ({ detail: [{ loc: ["body", "email"], msg: "value is not a valid email address" }] }) }));
  assert.match(r.errores.email, /correo válido/);
  assert.equal(r.estado.texto, "Revisa los campos marcados.");
  const corte = await enviarPostulacion(datos, async () => { throw new TypeError("Failed to fetch"); });
  assert.deepEqual(corte.errores, {});
  assert.match(corte.estado.texto, /Revisa tu conexión/);
});

// Las funciones puras de la postulación se cargan sin montar nada.
async function cargarPostulacion() {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const ts = require("typescript");
  const { readFileSync } = await import("node:fs");
  const { compileFunction } = await import("node:vm");
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${postulacion}`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports", "process"])(require, exports, { env: {} });
  return exports;
}
