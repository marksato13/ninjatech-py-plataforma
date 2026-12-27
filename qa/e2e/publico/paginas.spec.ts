import { expect, test, type Page } from "@playwright/test";

/**
 * Páginas públicas interiores sobre el sistema de la portada (#362):
 * una sola marca, tres áreas, menú configurable, teclado, movimiento
 * reducido, logo estable a 320 y 390 px y póster con red lenta.
 */

const PAGINAS = [
  { ruta: "/nosotros", titulo: /Un solo equipo/ },
  { ruta: "/servicios", titulo: /Servicios en tres áreas/ },
  { ruta: "/proyectos", titulo: /Lo que hemos construido/ },
  { ruta: "/contacto", titulo: /Cuéntanos qué necesitas/ },
  { ruta: "/login", titulo: /Inicia sesión/ },
];
const PROHIBIDO = /pymes|Ninja Sec|Ninja Dev|Ninja Cloud|Ninja Infra|Lo que hay que saber/i;

async function menuConfigurado(page: Page) {
  await page.route("**/navigation/public", route => route.fulfill({ json: {
    visibles: ["/servicios", "/proyectos", "/nosotros", "/contacto", "/login"],
  } }));
}

test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

for (const { ruta, titulo } of PAGINAS) {
  test(`${ruta}: una marca, menú configurado y página actual marcada`, async ({ page }) => {
    const errores: string[] = [];
    page.on("pageerror", e => errores.push(e.message));
    await menuConfigurado(page);
    const respuesta = await page.goto(ruta);
    expect(respuesta!.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(titulo);
    await expect(page.locator("header a.logo")).toHaveAttribute("href", "/");
    await expect(page.locator("header nav a")).toHaveText(["Servicios", "Proyectos", "Nosotros", "Contacto"]);
    const actual = ruta === "/login" ? page.locator("header a.ingresar") : page.locator(`header nav a[href="${ruta}"]`);
    await expect(actual).toHaveAttribute("aria-current", "page");
    // En /contacto la llamada de la cabecera sobra: ya estás en el formulario.
    await expect(page.locator("header .acciones a.boton")).toHaveCount(ruta === "/contacto" ? 0 : 1);
    await expect(page.locator("body")).not.toContainText(PROHIBIDO);
    expect(errores).toEqual([]);
  });
}

test("/servicios: tres áreas con escena, destacados del panel y formulario por área", async ({ page }) => {
  await page.route("**/services/homepage", route => route.fulfill({ json: [
    { slug: "fixture", title: "Servicio de prueba", summary: "Resumen", media: {} },
  ] }));
  await page.route("**/services/", route => route.fulfill({ json: [
    { id: 1, title: "Auditoría", category: "seguridad" },
    { id: 2, title: "Firewall", category: "infraestructura" },
    { id: 3, title: "Sistema a medida", category: "desarrollo" },
    { id: 4, title: "AWS", category: "nube" },
  ] }));
  await page.goto("/servicios");
  for (const area of ["ciberseguridad", "infraestructura", "desarrollo"]) {
    await expect(page.locator(`section#${area} [data-escena="${area}"]`)).toHaveCount(1);
  }
  await expect(page.getByRole("heading", { name: "Servicio de prueba" })).toBeVisible();
  await expect(page.locator("optgroup")).toHaveCount(3);
  await expect(page.locator("optgroup").nth(0)).toHaveAttribute("label", "Ciberseguridad");
  await expect(page.locator("option", { hasText: "AWS" })).toHaveCount(0);
});

async function projectSection(page: Page, id: string) {
  // El navegador resuelve el fragmento en toda la página, incluida la cabecera.
  const target = page.locator(`[id="${id}"]`);
  await expect(target).toHaveCount(1);
  const section = target.and(page.locator("main section"));
  await expect(section).toHaveCount(1);
  return section;
}

test("/servicios: cada enlace de trabajos apunta a una sección publicada", async ({ page }) => {
  await page.goto("/servicios");
  const targets = await page.locator('main a[href^="/proyectos#"]').evaluateAll(
    links => links.map(link => (link as HTMLAnchorElement).hash),
  );
  expect(targets).toEqual(expect.arrayContaining(["#infraestructura", "#desarrollo", "#en-preparacion"]));
  await page.goto("/proyectos");
  for (const target of targets) {
    await projectSection(page, target.slice(1));
  }
});

test.describe("Servicios a Proyectos con entrada táctil", { tag: "@tactil-publico" }, () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  for (const area of ["infraestructura", "desarrollo", "en-preparacion"]) {
    test(`al tocar el enlace se ve el título de #${area} bajo la cabecera`, async ({ page }) => {
      const destino = `/proyectos#${area}`;
      const desborde = () => page.evaluate(() =>
        document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      let jsErrors = 0;
      page.on("pageerror", () => jsErrors++);
      // HomeHeader inserta la imagen después de leer las preferencias en el cliente.
      const logo = page.locator("header.cabecera a.logo img");
      const response = await page.goto("/servicios");
      expect(response?.status()).toBe(200);
      await expect(page).toHaveURL("/servicios");
      await expect(logo).toHaveCount(1);
      expect(await page.evaluate(() => [innerWidth, innerHeight])).toEqual([390, 844]);
      expect(await page.evaluate(() => navigator.maxTouchPoints)).toBeGreaterThan(0);
      expect(await desborde()).toBe(0);

      // El documento puede cambiar durante el toque. Escuchar antes de navegar.
      const link = page.locator(`main a[href="${destino}"]`);
      await link.evaluate(a => a.addEventListener("pointerdown", event => {
        if (event instanceof PointerEvent && event.isTrusted && event.pointerType === "touch") {
          console.debug("qa454:touch");
        }
      }, { once: true }));
      await Promise.all([
        page.waitForEvent("console", { predicate: msg => msg.text() === "qa454:touch", timeout: 10_000 }),
        link.tap(),
      ]);
      await expect(page).toHaveURL(destino);
      await expect(logo).toHaveCount(1);

      const seccion = await projectSection(page, area);
      const titulo = seccion.getByRole("heading", { level: 2 });
      await expect(titulo).toBeVisible();
      await expect.poll(() => titulo.evaluate(async el => {
        await document.fonts.ready;
        const header = document.querySelector("header.cabecera");
        const rect = el.getBoundingClientRect();
        if (!header || rect.top < Math.max(0, header.getBoundingClientRect().bottom) ||
            rect.bottom > innerHeight) return false;
        // Al desplazarse, el título puede pasar un instante por el área visible.
        for (let i = 0; i < 8; i++) {
          await new Promise(requestAnimationFrame);
          if (Math.abs(el.getBoundingClientRect().top - rect.top) >= 0.5) return false;
        }
        const x = rect.left + rect.width / 2;
        return el.contains(document.elementFromPoint(x, rect.top + rect.height / 2));
      })).toBe(true);
      expect(await desborde()).toBe(0);
      expect(jsErrors).toBe(0);
    });
  }
});

test("/proyectos: casos por área, anclas conservadas y nube en preparación", async ({ page }) => {
  await page.goto("/proyectos");
  await expect(page.locator("section#desarrollo #plataforma-ninjasec")).toHaveCount(1);
  await expect(page.locator("section#infraestructura #lab-alta-disponibilidad")).toHaveCount(1);
  await expect(page.locator("#en-preparacion #aws")).toHaveCount(1);
  await expect(page.locator("#migracion-firewall")).toHaveCount(0);
  await expect(page.getByText("Alcance:").first()).toBeVisible();
});

test("/login: escena quieta y formulario alcanzable con teclado", async ({ page }) => {
  await page.goto("/login");
  await expect.poll(() => page.locator('[data-escena="portada"] img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator("video")).toHaveCount(0);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Saltar al contenido" })).toBeFocused();
  await page.keyboard.press("Enter");
  const correo = page.locator('input[type="email"]');
  for (let i = 0; i < 25 && !(await correo.evaluate(el => el === document.activeElement)); i++) {
    await page.keyboard.press("Tab");
  }
  await expect(correo).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator('input[autocomplete="current-password"]')).toBeFocused();
});

test("movimiento reducido: póster sin vídeo en nosotros y servicios", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const ruta of ["/nosotros", "/servicios"]) {
    await page.goto(ruta);
    const escenas = page.locator("[data-escena]");
    for (let i = 0; i < await escenas.count(); i++) {
      await escenas.nth(i).scrollIntoViewIfNeeded();
      // `complete` también es true con una imagen rota: se exige que se haya decodificado.
      await expect.poll(() => escenas.nth(i).locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    }
    await expect(page.locator("video")).toHaveCount(0);
  }
});

for (const ancho of [320, 390]) {
  test(`logo a ${ancho} px: misma altura en ambos temas, caja estable y sin desborde`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 800 });
    for (const ruta of ["/", ...PAGINAS.map(p => p.ruta)]) {
      await page.goto(ruta);
      const caja = page.locator("header a.logo");
      const logo = caja.locator("img");
      await expect(logo).toHaveJSProperty("naturalWidth", 296);
      const antes = await caja.boundingBox();
      const altoClaro = await logo.evaluate((img: HTMLImageElement) => {
        const r = img.getBoundingClientRect();
        return Math.min(r.height, r.width * img.naturalHeight / img.naturalWidth);
      });
      await page.getByRole("button", { name: "Tema oscuro" }).click();
      await expect(logo).toHaveJSProperty("naturalWidth", 409);
      expect(await caja.boundingBox()).toEqual(antes);
      const altoOscuro = await logo.evaluate((img: HTMLImageElement) => {
        const r = img.getBoundingClientRect();
        return Math.min(r.height, r.width * img.naturalHeight / img.naturalWidth);
      });
      expect(Math.abs(altoClaro - altoOscuro)).toBeLessThan(1);
      expect(altoOscuro).toBeGreaterThanOrEqual(26);
      await expect(page.locator('header a[href="/login"]')).toBeInViewport();
      await expect(page.getByRole("button", { name: "Abrir menú" })).toBeInViewport();
      const desborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(desborde).toBe(0);
      await page.getByRole("button", { name: "Tema oscuro" }).click();
    }
  });
}

test("póster de portada con red lenta: título, menú y logo disponibles mientras carga", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let liberar!: () => void;
  const retenido = new Promise<void>(r => { liberar = r; });
  await page.route("**/brand/portada/portada-claro.webp", async route => {
    await retenido;
    await route.continue();
  });
  await page.route("**/brand/portada/portada-claro.{webm,mp4}", route => route.abort());
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const poster = page.locator('[data-escena="portada"] > img');
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Abrir menú" })).toBeVisible();
  await expect(page.locator("header a.logo img")).toHaveJSProperty("complete", true);
  expect(await poster.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(false);
  const escena = await page.locator('[data-escena="portada"]').boundingBox();
  expect(escena!.height).toBeGreaterThan(150);
  liberar();
  await expect(poster).toHaveJSProperty("complete", true);
  expect(await page.locator('[data-escena="portada"]').boundingBox()).toEqual(escena);
});

/**
 * Todo enlace que abre pestaña nueva lo anuncia.
 *
 * Esta prueba mira el CÓDIGO y no la página, a propósito: hoy el sitio
 * público no pinta ni un solo enlace externo. `portafolio.ts` no declara
 * `enlaces` en ningún proyecto y las cinco entradas de `REDES` tienen la URL
 * vacía, así que el pie tampoco los muestra. Una aserción sobre el DOM
 * recorrería cero elementos y pasaría sin comprobar nada.
 *
 * Leyendo el código encuentra los dos `target="_blank"` que existen, y sigue
 * sirviendo el día que alguien añada un tercero.
 */
test("todo target=_blank del sitio público anuncia la pestaña nueva", async () => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  const raiz = path.resolve(__dirname, "../../../PY-MK/frontend/src");
  const carpetas = [path.join(raiz, "app", "(public)"), path.join(raiz, "components", "public")];

  const archivos: string[] = [];
  for (const carpeta of carpetas) {
    const encontrar = async (dir: string) => {
      for (const e of await fs.readdir(dir, { withFileTypes: true })) {
        const completo = path.join(dir, e.name);
        if (e.isDirectory()) await encontrar(completo);
        else if (e.name.endsWith(".tsx")) archivos.push(completo);
      }
    };
    await encontrar(carpeta);
  }

  const AVISO = "se abre en una pestaña nueva";
  const sinAviso: string[] = [];
  let encontrados = 0;

  for (const archivo of archivos) {
    const fuente = await fs.readFile(archivo, "utf8");
    for (const bloque of fuente.split(/<a\b/).slice(1)) {
      const anchor = bloque.slice(0, bloque.indexOf("</a>") + 4);
      if (!/target=["{]?["']?_blank/.test(anchor)) continue;
      encontrados += 1;
      if (!anchor.includes(AVISO)) {
        sinAviso.push(path.relative(raiz, archivo));
      }
    }
  }

  // Si esto falla, la prueba se volvió vacía: alguien quitó los enlaces y
  // ya no está comprobando nada.
  expect(encontrados, "no hay ningún target=_blank que revisar").toBeGreaterThan(0);
  expect(sinAviso, `enlaces que abren pestaña nueva sin avisarlo: ${sinAviso.join(", ")}`).toEqual([]);
});

/**
 * Complemento del anterior, para cuando los enlaces empiecen a existir: si
 * hay alguno en la página, su nombre accesible tiene que decir que abre otra
 * pestaña. Hoy recorre cero y por eso NO sustituye a la prueba de código.
 */
test("si hay enlaces externos pintados, su nombre accesible lo dice", async ({ page }) => {
  for (const ruta of ["/", "/proyectos", "/servicios", "/nosotros", "/contacto"]) {
    await page.goto(ruta);
    const externos = page.locator('a[target="_blank"]');
    for (let i = 0; i < (await externos.count()); i++) {
      const nombre = (await externos.nth(i).getAttribute("aria-label")) ?? (await externos.nth(i).innerText());
      expect(nombre, `${ruta}: enlace externo sin aviso`).toContain("pestaña nueva");
    }
  }
});

/**
 * El aviso de pestaña nueva se recorta en TODA página que pinte el pie.
 *
 * Lo encontró una QA independiente sobre 6fd027e: `.solo-lectores` vivía
 * anidada dentro de `.home-consulting`, en `home.css`. Las páginas que usan
 * `SiteFooter` a través de `PublicPageShell` —`/clave` entre ellas— no
 * importan esa hoja ni tienen ese contenedor, así que el texto se veía.
 *
 * La prueba inyecta un enlace con la misma estructura que el del pie, porque
 * hoy no se pinta ninguno: las cinco entradas de `REDES` tienen la URL vacía.
 * Sin inyectar no habría nada que medir.
 */
for (const ruta of ["/clave", "/proyectos"]) {
  for (const ancho of [390, 1440]) {
    for (const tema of ["dark", "light"] as const) {
      test(`${ruta} a ${ancho} px en ${tema}: el aviso de pestaña nueva queda recortado`, async ({ page }) => {
        await page.setViewportSize({ width: ancho, height: ancho === 390 ? 844 : 900 });
        await page.emulateMedia({ colorScheme: tema });
        await page.goto(ruta);

        const pie = page.locator("footer");
        await expect(pie).toBeVisible();

        // Misma estructura que `site-footer.tsx`, dentro del propio pie.
        await pie.evaluate(el => {
          const a = document.createElement("a");
          a.href = "https://ejemplo.invalid/";
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.id = "enlace-sintetico";
          a.textContent = "LinkedIn";
          const aviso = document.createElement("span");
          aviso.className = "solo-lectores";
          aviso.textContent = " (se abre en una pestaña nueva)";
          a.appendChild(aviso);
          el.appendChild(a);
        });

        const aviso = page.locator("#enlace-sintetico .solo-lectores");
        const medido = await aviso.evaluate(el => {
          const st = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return { clipPath: st.clipPath, position: st.position, ancho: Math.round(r.width), alto: Math.round(r.height) };
        });

        expect(medido.clipPath, "el aviso no está recortado: se ve como texto").toBe("inset(50%)");
        expect(medido.position).toBe("absolute");
        expect(medido.ancho).toBe(1);
        expect(medido.alto).toBe(1);

        // Recortado, pero sigue en el nombre accesible.
        await expect(page.locator("#enlace-sintetico")).toHaveAccessibleName(/se abre en una pestaña nueva/);
      });
    }
  }
}
