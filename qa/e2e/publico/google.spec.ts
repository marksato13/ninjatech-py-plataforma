import { expect, test } from "@playwright/test";

const config = "**/api/v1/auth/google/config";
const sdk = "https://accounts.google.com/gsi/client";
const enabled = { enabled: true, client_id: "temporal.apps.googleusercontent.com" };

test("sin cliente OAuth, permite acceder con contraseña y recuperar acceso", async ({ page }) => {
  await page.route(config, route => route.fulfill({ json: { enabled: false, client_id: "" } }));
  await page.goto("/login");
  await expect(page.locator(".google-signin-block")).toBeHidden();
  await expect(page.locator('button[type="submit"]')).toBeEnabled();
  await expect(page.getByRole("link", { name: "¿Olvidaste tu contraseña?" })).toHaveAttribute("href", "/recuperar");
});

test("Google simulado se recupera de una caída, muestra un rechazo y acepta un cliente temporal", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.route(config, route => route.fulfill({ json: enabled }));
  // El doble responde en el navegador aislado. Ninguna cuenta real participa.
  await page.route(sdk, route => route.fulfill({
    contentType: "application/javascript",
    body: `let callback;
      window.google = { accounts: { id: {
        initialize(options) { callback = options.callback; },
        renderButton(parent, options) {
          const button = document.createElement('button');
          button.type = 'button';
          button.style.width = options.width + 'px';
          button.textContent = 'Google de prueba';
          button.onclick = () => callback({ credential: 'prueba-local' });
          parent.appendChild(button);
        }
      } } };`,
  }));
  await page.route(sdk, route => route.abort(), { times: 1 });
  const user = { id: 1001, name: "Cliente temporal", email: "qa@example.org", role: "client" };
  let attempts = 0;
  await page.route("**/api/v1/auth/google", async route => {
    expect(route.request().postDataJSON()).toEqual({ credential: "prueba-local" });
    attempts++;
    if (attempts === 1) {
      await route.fulfill({ status: 403, json: { message: "Cuenta de prueba inactiva" } });
      return;
    }
    await route.fulfill({
      json: { access_token: "sesion.sintetica.local", token_type: "bearer", redirect_to: "/portal", user },
    });
  });
  // El contrato y la sesión de /auth/me se prueban por separado en FastAPI.
  await page.route("**/portal*", route => route.fulfill({ contentType: "text/html", body: "<main>Portal QA</main>" }));
  await page.goto("/login");
  await page.getByRole("button", { name: "volver a intentar" }).click();
  const button = page.getByRole("button", { name: "Google de prueba" });
  await button.click();
  await expect(page.getByText("Cuenta de prueba inactiva")).toBeVisible();
  await expect(page.locator('input[type="email"]')).toBeEditable();
  await button.click();
  await expect(page).toHaveURL(/\/portal$/);
  expect(attempts).toBe(2);
});
