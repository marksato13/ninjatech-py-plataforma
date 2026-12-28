import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
const hero = '[data-escena="portada"]';

test("respeta navegación configurada y servicios destacados", async ({ page }) => {
  await page.route("**/navigation/public", route => route.fulfill({ json: {
    visibles: ["/proyectos", "/colabora", "/nosotros", "/login"],
  } }));
  await page.route("**/services/homepage", route => route.fulfill({ json: [
    { slug: "fixture", title: "Servicio de prueba", summary: "Resumen", media: {} },
  ] }));
  await page.goto("/");
  const colabora = (process.env.NEXT_PUBLIC_CAPSULAS_ACTIVAS ?? "").split(",").includes("colabora");
  const expected = colabora ? ["Proyectos", "Colabora", "Nosotros"] : ["Proyectos", "Nosotros"];
  await expect(page.locator("header nav a")).toHaveText(expected);
  await expect(page.getByRole("heading", { name: "Servicio de prueba" })).toBeVisible();
  await expect(page.locator('header a[href="/login"]')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Abrir menú" }).click();
  await expect(page.locator("header nav a")).toHaveText(expected);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Abrir menú" })).toBeFocused();
});

test("conserva los destinos cuando falla el menú público", async ({ page }) => {
  await page.route("**/navigation/public", route => route.fulfill({ status: 503 }));
  await page.goto("/");
  await expect(page.locator('header nav a[href="/servicios"]')).toBeVisible();
  await expect(page.locator('header nav a[href="/proyectos"]')).toBeVisible();
});

test("reproduce en vista, respeta la pausa y deja el área terminada sin control", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/");
  const scene = page.locator(hero);
  const video = scene.locator("video");
  await expect(video).toHaveJSProperty("paused", false);
  await expect(video).toHaveJSProperty("loop", true);
  await scene.getByRole("button", { name: /Pausar/ }).click();
  await expect(scene.getByRole("button", { name: /Reanudar/ })).toHaveAttribute("aria-pressed", "true");
  await page.locator("#metodo").scrollIntoViewIfNeeded();
  await scene.scrollIntoViewIfNeeded();
  await expect(video).toHaveJSProperty("paused", true);
  await scene.getByRole("button", { name: /Reanudar/ }).click();
  await expect(video).toHaveJSProperty("paused", false);
  const area = page.locator('[data-escena="desarrollo"]');
  await area.evaluate(el => el.scrollIntoView({ block: "start" }));
  await expect(video).toHaveJSProperty("paused", true);
  await expect(area.locator("video")).toHaveJSProperty("paused", false);
  await area.locator("video").evaluate((v: HTMLVideoElement) => { v.currentTime = v.duration - 0.2; });
  await expect(area.locator("video")).toHaveJSProperty("ended", true);
  await expect(area.getByRole("button")).toHaveCount(0);
  await scene.scrollIntoViewIfNeeded();
  await expect(video).toHaveJSProperty("paused", false);
  await area.evaluate(el => el.scrollIntoView({ block: "start" }));
  await expect(area.locator("video")).toHaveJSProperty("ended", true);
  expect(errors).toEqual([]);
});

test("movimiento reducido, carga diferida y logo estable en móvil", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const assets: string[] = [];
  page.on("request", r => { if (r.url().includes("/brand/portada/")) assets.push(r.url()); });
  await page.goto("/");
  const logo = page.locator("header img");
  await expect(logo).toHaveJSProperty("naturalWidth", 296);
  await expect(page.locator('header a[href="/login"]')).toBeInViewport();
  const box = await logo.boundingBox();
  expect(assets.some(url => /oscuro|desarrollo|infraestructura|ciberseguridad/.test(url))).toBe(false);
  await page.getByRole("button", { name: "Tema oscuro" }).click();
  await expect(logo).toHaveJSProperty("naturalWidth", 409);
  expect(await logo.boundingBox()).toEqual(box);
  for (const area of ["portada", "infraestructura", "desarrollo"]) {
    const scene = page.locator(`[data-escena="${area}"]`);
    await scene.scrollIntoViewIfNeeded();
    await expect(scene.locator("img")).toHaveAttribute("src", new RegExp(area + "-oscuro.webp"));
    await expect(scene.locator("img")).toHaveJSProperty("complete", true);
  }
  await expect(page.locator("video")).toHaveCount(0);
  expect(assets.filter(url => /\.(webm|mp4)$/.test(url))).toEqual([]);
});

for (const failBoth of [false, true]) {
  test(failBoth ? "fallo doble conserva póster sin botón" : "MP4 sustituye WebM", async ({ page }) => {
    await page.route("**/portada-claro.webm", route => route.abort());
    if (failBoth) await page.route("**/portada-claro.mp4", route => route.abort());
    const mp4 = page.waitForRequest("**/portada-claro.mp4");
    await page.goto("/");
    await mp4;
    const scene = page.locator(hero);
    if (failBoth) {
      await expect(scene.locator("video, button")).toHaveCount(0);
      await expect(scene.locator("img")).toHaveJSProperty("complete", true);
    } else {
      await expect(scene.locator("video")).toHaveJSProperty("paused", false);
      await expect(scene.getByRole("button", { name: /Pausar/ })).toBeVisible();
    }
  });
}

test.describe("portada móvil oscura con red limitada", () => {
  test.use({ isMobile: true, hasTouch: true, colorScheme: "dark", reducedMotion: "reduce" });

  for (const width of [320, 390]) {
    test(`logo completo y una sola descarga del póster a ${width} px`, async ({ page }, testInfo) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height: 844 });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false, latency: 400, downloadThroughput: 50_000, uploadThroughput: 50_000,
      });

      // Contar desde la primera petición, antes de que React resuelva el tema.
      const posters: string[] = [];
      page.on("request", request => {
        const path = new URL(request.url()).pathname;
        if (/^\/brand\/portada\/portada-.*\.webp$/.test(path)) posters.push(path);
      });
      await page.goto("/", { waitUntil: "load", timeout: 75_000 });

      const poster = page.locator(hero).locator("img");
      const logo = page.locator("header img");
      await expect(poster).toHaveAttribute("src", "/brand/portada/portada-oscuro.webp");
      await expect(logo).toHaveAttribute("src", "/brand/portada/logo-oscuro.webp");
      for (const image of [poster, logo]) {
        await image.evaluate((img: HTMLImageElement) => img.decode());
      }
      await expect(logo).toHaveJSProperty("naturalWidth", 409);
      await expect(logo).toHaveJSProperty("naturalHeight", 80);
      await expect(logo).toBeVisible();
      await expect(logo).toBeInViewport({ ratio: 1 });
      const theme = page.getByRole("button", { name: "Tema oscuro" });
      await expect(theme).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByRole("button", { name: "Abrir menú" })).toBeInViewport();
      const box = await logo.boundingBox();
      const control = await theme.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(control!.x);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      expect(posters).toEqual(["/brand/portada/portada-oscuro.webp"]);

      // El final de la respuesta de red no equivale al instante de pintado.
      const posterResponseMs = await poster.evaluate((img: HTMLImageElement) =>
        performance.getEntriesByName(img.currentSrc, "resource")[0]?.toJSON().responseEnd,
      );
      await testInfo.attach(`medidas-${width}`, {
        body: JSON.stringify({ width, logo: box, control, posters, posterResponseMs }),
        contentType: "application/json",
      });
      await testInfo.attach(`portada-oscura-${width}`, {
        body: await page.screenshot(), contentType: "image/png",
      });
    });
  }
});
