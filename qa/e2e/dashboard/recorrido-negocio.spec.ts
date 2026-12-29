import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";

import { CUENTAS, iniciarSesion, type Cuenta } from "../soporte/sesion";

/**
 * D-33. El recorrido del negocio de punta a punta, con las tres personas que
 * lo hacen en la vida real y cada una en su propia sesión:
 *
 *   cliente       pide el trabajo desde su portal
 *   administrador lo revisa, lo cotiza y envía la cotización
 *   cliente       la aprueba (el servidor crea la orden)
 *   administrador asigna la orden a un colaborador
 *   colaborador   la inicia y la termina con una nota
 *   cliente       da su conformidad
 *   administrador cierra la orden
 *
 * Crea sus propios datos con un título único, así que puede repetirse sobre
 * la misma base sin chocar con otra vuelta. No hay esperas fijas: cada paso
 * espera a lo que la persona vería en pantalla.
 */

const COLABORADOR = "Demo Collaborator"; // Nombre de collab@ninjasec.local en el seed.

async function sesion(browser: Browser, cuenta: Cuenta): Promise<Page> {
  // Un contexto propio por persona: cookies y almacenamiento separados, como
  // tres navegadores distintos. Las opciones del proyecto se pasan a mano
  // porque un contexto creado aquí no las hereda solo.
  const { baseURL, locale, timezoneId } = test.info().project.use;
  const contexto = await browser.newContext({ baseURL, locale, timezoneId });
  const page = await contexto.newPage();
  await iniciarSesion(page, cuenta);
  return page;
}

/** Confirma un diálogo de SweetAlert por su título y su botón, y espera a que se cierre. */
async function confirmar(page: Page, titulo: RegExp, boton: string, nota?: string) {
  const dialogo = page.getByRole("dialog", { name: titulo });
  if (nota !== undefined) await dialogo.getByRole("textbox").fill(nota);
  await dialogo.getByRole("button", { name: boton, exact: true }).click();
  await expect(dialogo).toBeHidden();
}

/** La insignia de estado de una ficha, junto a su título. */
const estadoDeFicha = (page: Page): Locator => page.locator(".section-heading").first();

/** Número que el servidor pone al final de la dirección, por ejemplo /portal/work-orders/12. */
function idDe(page: Page, ruta: string): number {
  const id = Number(new URL(page.url()).pathname.split(`${ruta}/`)[1]);
  expect(Number.isSafeInteger(id) && id > 0, `Se esperaba un número en ${page.url()}`).toBe(true);
  return id;
}

test("recorrido del negocio: solicitud, cotización, aprobación, orden, ejecución y conformidad", async ({ browser }) => {
  // Seis pasos con tres sesiones: más tiempo que una prueba de una sola pantalla.
  test.setTimeout(150_000);
  const titulo = `Recorrido E2E ${randomUUID().slice(0, 8)}`;

  const cliente = await sesion(browser, CUENTAS.cliente);
  const admin = await sesion(browser, CUENTAS.admin);
  const colaborador = await sesion(browser, CUENTAS.colaborador);

  await test.step("el cliente pide el trabajo desde su portal", async () => {
    await cliente.goto("/portal/work-orders");
    await cliente.getByRole("button", { name: "Pedir un trabajo" }).click();
    const formulario = cliente.getByRole("dialog", { name: "Nueva solicitud" });
    await formulario.getByLabel("Qué se necesita").fill(titulo);
    await formulario.getByLabel("Detalle (opcional)").fill("Revisar la red de la oficina principal.");
    await formulario.getByRole("button", { name: "Registrar solicitud" }).click();
    await expect(formulario).toBeHidden();
    await expect(cliente.getByText(titulo, { exact: true })).toBeVisible();
  });

  let numeroCotizacion = "";
  await test.step("el administrador la revisa, la cotiza y la envía", async () => {
    await admin.goto("/dashboard/work-requests");
    await admin.getByRole("searchbox", { name: "Buscar en solicitudes" }).fill(titulo);
    const solicitud = admin.getByRole("article").filter({ hasText: titulo });
    await solicitud.getByRole("button", { name: "Pasar a revisión" }).click();
    await solicitud.getByRole("button", { name: "Crear cotización" }).click();
    await expect(admin).toHaveURL(/\/dashboard\/quotes\/\d+$/);

    await admin.getByRole("button", { name: "Añadir ítem" }).click();
    await admin.getByLabel("Descripción").fill("Revisión de la red y del cableado");
    await admin.getByLabel("Cantidad").fill("2");
    await admin.getByLabel("Precio unitario").fill("50");
    await admin.getByRole("button", { name: "Guardar borrador" }).click();
    // El total queda por debajo de los topes de revisión: se envía sin pasar por gerencia.
    await admin.getByRole("button", { name: "Enviar cotización" }).click();
    await confirmar(admin, /Enviar la cotización/, "Enviar cotización");
    await expect(estadoDeFicha(admin)).toContainText("Esperando respuesta");

    numeroCotizacion = (await admin.getByRole("heading", { level: 2, name: /^COT-/ }).textContent())?.trim() ?? "";
    expect(numeroCotizacion).toMatch(/^COT-\d+-1$/);
  });

  let ordenId = 0;
  await test.step("el cliente aprueba la cotización y se crea la orden", async () => {
    await cliente.goto("/portal/work-orders");
    await cliente.getByRole("link", { name: numeroCotizacion, exact: true }).click();
    await expect(cliente.getByRole("heading", { level: 2, name: numeroCotizacion })).toBeVisible();
    await cliente.getByRole("button", { name: "Aprobar", exact: true }).click();
    await confirmar(cliente, /Aprobar por/, "Aprobar cotización");
    await expect(estadoDeFicha(cliente)).toContainText("Aprobada");

    await cliente.getByRole("link", { name: "Ver orden" }).click();
    await expect(cliente).toHaveURL(/\/portal\/work-orders\/\d+$/);
    ordenId = idDe(cliente, "/portal/work-orders");
    await expect(cliente.getByRole("heading", { level: 2, name: `: ${titulo}` })).toBeVisible();
  });

  let ordenTexto = "";
  await test.step("el administrador asigna la orden a un colaborador", async () => {
    await admin.goto(`/dashboard/work-orders/${ordenId}`);
    const cabecera = admin.getByRole("heading", { level: 2, name: `: ${titulo}` });
    await expect(cabecera).toBeVisible();
    ordenTexto = (await cabecera.textContent())?.trim() ?? "";
    await expect(estadoDeFicha(admin)).toContainText("Pendiente de asignar");
    await admin.getByLabel("Responsable").selectOption({ label: COLABORADOR });
    await admin.getByRole("button", { name: "Asignar", exact: true }).click();
    await expect(estadoDeFicha(admin)).toContainText("Asignada");
  });

  await test.step("el colaborador la inicia y la termina", async () => {
    await colaborador.goto("/dashboard/mis-ordenes");
    // La tarjeta más interna que contiene esta orden y sus botones.
    const tarjeta = colaborador.locator("div")
      .filter({ has: colaborador.getByText(ordenTexto, { exact: true }) })
      .filter({ has: colaborador.getByRole("button", { name: "Ver detalle" }) })
      .last();
    await expect(tarjeta).toContainText("Asignada");
    await tarjeta.getByRole("button", { name: "Iniciar" }).click();
    await expect(tarjeta).toContainText("En curso");
    await tarjeta.getByRole("button", { name: "Terminar" }).click();
    await confirmar(colaborador, /Qué se hizo/, "Terminar orden", "Se revisó la red y quedó funcionando.");
    await expect(tarjeta).toContainText("Terminada, por aceptar");
  });

  await test.step("el cliente da su conformidad", async () => {
    await cliente.goto(`/portal/work-orders/${ordenId}`);
    await expect(estadoDeFicha(cliente)).toContainText("Terminada, por aceptar");
    // La nota del colaborador es visible para el cliente.
    await expect(cliente.getByText("Se revisó la red y quedó funcionando.").first()).toBeVisible();
    await cliente.getByRole("button", { name: "Dar conformidad" }).click();
    await confirmar(cliente, /El trabajo está conforme/, "Dar conformidad");
    await expect(estadoDeFicha(cliente)).toContainText("Aceptada, por cerrar");
    await expect(cliente.getByRole("button", { name: "Dar conformidad" })).toHaveCount(0);
  });

  await test.step("el administrador cierra la orden", async () => {
    await admin.goto(`/dashboard/work-orders/${ordenId}`);
    await expect(estadoDeFicha(admin)).toContainText("Aceptada, por cerrar");
    await admin.getByRole("button", { name: "Cerrar orden" }).click();
    await confirmar(admin, /Cerrar la orden/, "Cerrar orden");
    await expect(estadoDeFicha(admin)).toContainText("Cerrada");
  });

  await Promise.all([cliente, admin, colaborador].map((p) => p.context().close()));
});
