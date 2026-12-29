# Implementación — Módulo Servicios

> Basado en: `DOCUMENTOS/11-MODULO-SERVICIOS.md`  
> Fecha: Mayo 2026

---

## Checklist de implementación

### Catálogo de servicios

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 1 | Cards con borde izquierdo verde seguridad | ✅ | `services/page.tsx` → `borderLeft: "3px solid var(--security)"` |
| 2 | Icono de escudo/categoría por servicio | ✅ | `services/page.tsx` → `serviceIcon()` |
| 3 | Nombre y descripción del servicio | ✅ | `services/page.tsx` |
| 4 | Precio referencial | ✅ | Columna `price_label VARCHAR(80)` en `Service` + chip azul en cada card de servicio ("💰 Desde S/ 800/mes") |
| 5 | Botón "Solicitar servicio" | ✅ | `services/page.tsx` |
| 6 | Crear servicio en catálogo (admin/super_admin) | ✅ | `services/page.tsx` → modal + `createService()` |
| 7 | Eliminar del catálogo (solo super_admin) | ✅ | `services/page.tsx` → `isSuperAdmin` + `deleteService()` |
| 21 | Editar con borrador, aprobación e historial | ✅ | `service-editor.tsx` + `services/routers/revisions.py`. Detalle en [Contenidos](20-MODULO-CONFIGURACION.md#20-p-12--contenidos-paso-3--2026-12-24) |

### Gestión de solicitudes (admin)

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 8 | Tabla de solicitudes: Solicitante, Servicio, Mensaje, Estado, Fecha | ✅ | `services/page.tsx` |
| 9 | KPIs: nuevas, en revisión | ✅ | `services/page.tsx` → badges en panel head |
| 10 | Filtro por estado | ✅ | `services/page.tsx` → select `filterStatus` |
| 11 | Transicionar estado inline (NEW→REVIEW→CLOSED) | ✅ | `services/page.tsx` → `STATUS_CFG.next` + `handleStatusChange()` |

### Acciones por rol

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 12 | Ver catálogo: todos (admin, super_admin) | ✅ | `services/page.tsx` |
| 13 | Crear servicio: admin / super_admin | ✅ | `services/page.tsx` + backend `POST /services/` |
| 14 | Solicitar servicio: admin / super_admin / cliente | ✅ | Modal de solicitud visible para todos |
| 15 | Ver solicitudes (todas): admin / super_admin | ✅ | `services/page.tsx` → `enabled: isAdmin` |
| 16 | Cambiar estado de solicitud: admin / super_admin | ✅ | `services/page.tsx` → botones dentro del panel de gestión |
| 17 | Eliminar del catálogo: solo super_admin | ✅ | `services/page.tsx` → `isSuperAdmin` + backend corregido |

### Estados de solicitud

| # | Estado | Color | Implementado |
|---|--------|-------|-------------|
| 18 | `NEW` → Nuevo | 🔵 badge-pending | ✅ |
| 19 | `REVIEW` → En revisión | 🟡 badge-draft | ✅ |
| 20 | `CLOSED` → Cerrado | ⚫ badge-archived | ✅ |

---

## Archivos modificados

| Archivo | Cambio |
|---------|--------|
| `backend/app/db/models/service.py` | Nueva columna `price_label: String(80) \| None` |
| `backend/app/modules/services/schemas/service.py` | `ServiceRead/Create` con `price_label`, `is_public`, `active` (Create acepta los flags con defaults `True`) |
| `backend/app/modules/services/routers/router.py` | `DELETE /services/{id}` ahora requiere solo `SUPER_ADMIN` (antes permitía `ADMIN`) |
| `frontend/src/lib/api/services.ts` | `ServiceItem` con `price_label`; `createService` payload acepta `price_label`, `is_public`, `active` |
| `frontend/src/app/(admin)/dashboard/services/page.tsx` | `isSuperAdmin`; `QK.services()` y `QK.serviceRequests()` en queryKeys; modal crear servicio; botón eliminar (super_admin); funciones `handleCreateService()` y `handleDeleteService()`. **Nuevo:** input `price_label` + 2 toggles (`active`, `is_public`) en el form de creación. **Nuevo:** chip azul con icono 💰 en cada card de servicio mostrando `price_label` |

---

## Archivos de referencia (sin cambios)

| Archivo | Rol |
|---------|-----|
| `frontend/src/lib/api/services.ts` | `getServices()`, `getServiceRequests()`, `createServiceRequest()`, `updateServiceRequestStatus()` |
| `backend/app/modules/services/routers/router.py` | `GET /services`, `POST /services`, `DELETE /services/{id}`, `GET /services/requests`, `POST /services/requests`, `PATCH /services/requests/{id}` |

---

## Pendientes

| # | Pendiente | Razón |
|---|-----------|-------|
| ~~11-P-01~~ | ~~Precio referencial en las cards~~ | ✅ **Implementado**: columna DB `price_label`, schema, input en form, chip azul en cards. 4 servicios seedeados con precios demo |
| ~~11-P-02~~ | ~~Portal cliente `/portal/services`~~ | ✅ **Implementado** en módulo 14 |
| ~~11-P-03~~ | ~~`is_public` y `active` en el form de creación~~ | ✅ **Implementado**: 2 toggles en el modal de creación con etiquetas dinámicas (`Activo`/`Inactivo`, `Público en /servicios`/`Solo interno`). Defaults a `true/true`. El schema `ServiceCreate` acepta los flags |
| ~~11-P-04~~ | ~~Ver solicitudes propias (cliente)~~ | ✅ **Implementado** en sesión anterior |
| ~~11-P-05~~ | ~~Migración Alembic para `price_label`~~ | ✅ **Resuelto** (verificado 2026-08-06): `20260522_01_pending_schema_updates.py:39-40` |
| ~~11-P-06~~ | ~~Servicios destacados en portada~~ | ✅ #349 (`dcd2a38`). Selección ordenada, medios y retirada. Ver `PY-MK/backend/tests/test_homepage_t4.py` y las verificaciones de esta ficha. |
| ~~11-P-07~~ | ~~Retirar la página pública de solución~~ | ✅ #358 (`94f3b88`). Se retiraron la ruta y sus enlaces públicos. |
| ~~11-P-08~~ | ~~Portada pública de Ninja Tech~~ | ✅ #362 (`79560ec`) y #372 (`424c748`). Ver los controles del póster y del movimiento reducido. |
| ~~11-P-09~~ | ~~Páginas públicas interiores sobre la portada~~ | ✅ #364 (`ed12eff`) y #369 (`e2c74e9`). Se conserva la evidencia de navegación y reproducción. |

## ~~11-P-06~~ · Servicios destacados en portada

El estado inicial de verificación pendiente quedó superado por las comprobaciones de abajo y la integración de #349. La portada conserva la selección explícita en `components/public/homepage-highlights.tsx`.

La organización del sitio se fija con HOMEPAGE_ORGANIZATION_ID en el backend. El valor por defecto deja vacía la selección pública. Los medios publicados se sirven con Cache-Control: no-store y se vuelven a autorizar en cada GET. La vista previa privada obtiene un Blob autenticado. Si el borrado físico falla después del commit auditado, la API conserva el resultado confirmado y registra una advertencia.

| Puerta local | Resultado |
|---|---|
| Autorización, orden, retirada, elegibilidad y borrado fallido | Pasó: 1 passed, 1 warning in 17.79s con FastAPI 0.165.0. La primera ejecución con FastAPI 0.116.1 falló al cargar conftest: AssertionError: Status code 204 must not have a response body. |
| PostgreSQL 16 desechable | Pasó: upgrade 20261221_03 a 20261221_04, downgrade a 20261221_03 y segundo upgrade. Salida final: 20261221_04 (head), MIGRATION_EXIT=0. El primer intento falló con ModuleNotFoundError: No module named app; el segundo fijó PYTHONPATH=/src. |
| Frontend TypeScript y ESLint | Pasó: TSC_EXIT=0, ESLINT_EXIT=0; sin diagnósticos. |
| Navegador con backend real | No se ejecutó en este bloque. El código de previsualización se revisó y la descarga autenticada se verificó en el cliente HTTP de pruebas. |
| Build Next.js | Pasó: Compiled successfully in 53s; Generating static pages using 13 workers (65/65) in 7.1s; BUILD_EXIT=0. |
| Diff y secretos | Pasó: DIFF_EXIT=0; no leaks found; GITLEAKS_EXIT=0. |
| Repetición de QA en navegador con routers reales y SQLite sintético | Pasó tras añadir a la CSP media-src self y blob: WebM privado con readyState 4, error null y lista de violaciones vacía. Salida 0. La primera ejecución reprodujo MEDIA_ELEMENT_ERROR: Media load rejected by URL safety check con un GET autenticado 200. |
| Selección no elegible y edición obsoleta | Pasó: 2 passed, 1 warning in 7.43s. Conserva el destacado oculto al ordenar y añadir; rechaza altas nuevas no elegibles y un guardado con selección anterior (409). |
| Reproducción de tarjetas y regresión de gestión | Pasó: PLAYWRIGHT_EXIT=0. Inicia en vista, pausa fuera, termina una vez, conserva controles y no reinicia. Movimiento reducido usa el póster. ESLINT_EXIT=0; BUILD_EXIT=0 (65/65). |
| CSP acotada y reproducción privada | Pasó: QA_INTERNAL=0 PLAYWRIGHT_EXIT=0 y QA_INTERNAL=1 PLAYWRIGHT_EXIT=0. En ambos: VIDEO privado [readyState, error, blob]: [4, null, true]; CSP nueva padre: []; CSP reproductor: []; URL revocada al retirar. La navegación interna registró previamente script-src/eval en el padre. Solo el documento estático del reproductor recibe media-src self y blob. Caddyfiles revisados en código: no definen una segunda CSP; QA sobre Next local, sin proxy. |
| CSP efectiva y UTF-8 tras revisión | Pasó: QA_INTERNAL=0 PLAYWRIGHT_EXIT=0 y QA_INTERNAL=1 PLAYWRIGHT_EXIT=0; una sola cabecera en el reproductor, media-src exacta, padre sin media-src y sin cambios en las directivas de base. El iframe sandbox allow-same-origin reprodujo y revocó la URL. VIDEO privado [readyState, error, blob]: [4, null, true]; CSP previa padre: [] CSP nueva padre: [] CSP reproductor: []. ESLint y build pasaron, 65/65 páginas. |
| Mensajes UTF-8 del router | Pasó: 3 passed, 1 warning in 5.73s. El test focalizado comprueba las cinco cadenas exactas y la respuesta HTTP de elegibilidad. |

## ~~11-P-07~~ · Retiro de la página pública de solución

- [x] Retirar la ruta pública, sus enlaces de cabecera, pie y portada y su entrada del sitemap. Con telemetría activa, la ruta debe devolver 404 y la portada y el sitemap deben seguir disponibles.

| Puerta local | Estado | Salida o motivo |
|---|---|---|
| Diff | Pasó | `DIFF_EXIT=0` |
| Instalación | Pasó | `added 467 packages in 1m` |
| ESLint, máximo cero avisos | Pasó | `ESLINT_EXIT=0` |
| Compilación con telemetría activa | Pasó | `✓ Generating static pages using 13 workers (64/64) in 3.0s` · `├ ○ /dashboard/soluciones` · `BUILD_EXIT=0` |
| HTTP local | Pasó | `GET /solucion 404` · `GET / 200 telemetria=activa enlaces_a_solucion=0` · `GET /sitemap.xml 200 /, /servicios, /proyectos, /nosotros, /contacto` |
| npm audit, umbral crítico | Pasó | `1 low severity vulnerability` (minimatch) |
| Gitleaks sobre el índice | Pasó | `no leaks found` · `GITLEAKS_EXIT=0` |
| pytest · catálogo de navegación | Pasó | `23 passed, 6 warnings in 6.18s` |
| pytest · suite completa | No se ejecutó | Se verificó el módulo de menús por rol, que cubre el cambio del catálogo. |
| Semgrep | No se ejecutó | El ejecutable local no está instalado en PATH. |
| Trivy | No se ejecutó | El ejecutable local no está instalado en PATH. |

### Catálogo de visitantes con telemetría activa

- [x] Eliminar la entrada de visitante de `/solucion`. La prueba consulta el menú público sin sesión con `capsulas_activas="telemetria"`, exige HTTP 200 y comprueba que la respuesta excluye la ruta.
- Antes del retiro, la prueba falló con `E   AssertionError: assert '/solucion' not in ['/', '/nosotros', '/servicios', '/proyectos', '/solucion', '/contacto', ...]`.

Comando ejecutado desde `PY-MK/backend` y salida final:

```powershell
$env:PYTHONPATH='.'
& "$env:LOCALAPPDATA/ninjasec-pruebas/venv312/Scripts/python.exe" -m pytest -q --disable-warnings tests/test_menus_por_rol.py
```

```text
tests\test_menus_por_rol.py .......................                      [100%]

======================= 23 passed, 6 warnings in 6.18s ========================
```

### 11-P-07 · Prueba de humo con y sin telemetría · 2026-12-16

- [x] En `qa/e2e/publico/humo.spec.ts`, exigir HTTP 404 en `/solucion` y excluir la ruta de `/sitemap.xml` con la telemetría encendida y apagada. Se conservan las condiciones de `/colabora` y del texto de portada.

Playwright 1.65.1 con Chromium y un servidor HTTP temporal en `127.0.0.1`. Se ejecutaron los casos de ruta y sitemap del proyecto `publico` con `NEXT_PUBLIC_CAPSULAS_ACTIVAS` vacío o con `telemetria,colabora`. Las respuestas válidas también se probaron con los dos casos condicionales. La única omisión corresponde al texto de portada que se comprueba con telemetría apagada.

❌ Antes del ajuste, la prueba dejó pasar una regresión simulada en `4dbef97`.

```text
telemetría=activa /solucion=200 sitemap=con ruta EXIT=0
2 passed (11.3s)
```

✅ Pasaron los casos con 404 y sitemap sin la ruta, la comprobación de tipos del archivo y `git diff --check`.

```text
telemetría=apagada /solucion=404 sitemap=sin ruta EXIT=0
4 passed (4.6s)
telemetría=activa /solucion=404 sitemap=sin ruta EXIT=0
1 skipped
3 passed (3.9s)
humo.spec.ts TS=5.9.2 DIAGNOSTICS=0
DIFF_EXIT=0
```

✅ Los controles negativos detectaron las dos regresiones simuladas en ambos modos. Los fallos de Playwright son los esperados al devolver HTTP 200 y volver a incluir la ruta en el sitemap.

```text
telemetría=apagada /solucion=200 sitemap=con ruta EXIT=1
Expected: 404
Received: 200
Expected substring: not "/solucion"
2 failed
telemetría=activa /solucion=200 sitemap=con ruta EXIT=1
Expected: 404
Received: 200
Expected substring: not "/solucion"
2 failed
```

⏭️ No se ejecutó el build ni se consultó un despliegue. El cambio se limita a comprobar que las pruebas detecten el incumplimiento de 11-P-07.

## ~~11-P-08~~ · Portada pública de Ninja Tech

- [x] Integrar en la ruta raíz el HTML aprobado de Hibiki, con navegación pública configurable, acceso al portal y una sola marca. Se conservan la selección de servicios de 11-P-06 y la autorización editorial de 12-P-12. Las tarjetas del prototipo no suplen una selección editorial vacía.
- [x] Servir los dos logos WebP extraídos del HTML y las cuatro escenas en sus dos temas. Los 24 archivos de escena entregados por el prototipo suman 958 820 bytes. El vídeo de portada vuelve a empezar, las áreas terminan una vez y el movimiento reducido usa únicamente imágenes. Si fallan ambos formatos, queda el póster sin control.
- [x] Verificar el build local en 127.0.0.1 con datos sintéticos. El fixture base de servicios es una selección vacía. Las pruebas Playwright interceptan las respuestas públicas para comprobar la selección con contenido, el fallo del menú y los cambios de visibilidad y orden.

- [x] Variante B integrada en `develop` mediante #372 (`424c748`). El CI de `c4244d1` aprobó los ocho controles. La versión llegó a `main` en el PR #409. La revisión documental no comprobó el despliegue.

- [x] ~~Añadir cobertura del logo oscuro y el póster en móvil con red limitada~~. En `qa/e2e/publico/portada.spec.ts`, los dos casos de «portada móvil oscura con red limitada» emulan Chromium a 320 y 390 px, con movimiento reducido, 400 ms de latencia y 50 kB/s. Comprueban la decodificación del logo de 409 × 80, que se vea entero sin invadir los controles y que se pida una sola imagen de portada del tema correcto. Adjuntan una captura y medidas de la cabecera y la respuesta de red. Desde `qa`, con la instancia de pruebas activa, ejecutar `npx playwright test --project=publico -g "portada móvil oscura con red limitada"`.
- [x] **QA independiente de Hibiki (Codex) sobre el candidato #372**, commit `dbc12c2`, que adelanta el póster sin romper la garantía de esta ficha. Compilación de ese commit servida en `http://127.0.0.1:8914/`, Chromium, **8 de 8 escenarios en verde**: anchos 390 y 1440 por cada uno de claro de sistema, claro guardado sobre sistema oscuro, oscuro, y oscuro guardado con movimiento reducido.

  En todos: **un solo `.webp`, el del tema correcto**, y ninguna imagen del otro tema **desde el primer fotograma con el póster decodificado**. Sin errores de hidratación ni de CSP, y sin vídeo con movimiento reducido.

  Es una verificación **independiente**, hecha con otro motor y otra compilación: no son las medidas de rendimiento propias que están en 11-P-09, que miden cuándo aparece el póster. Esta comprueba **qué se pide**, que es justo lo que protege la garantía `portada.spec.ts:72`.

| Puerta local | Estado | Salida o motivo |
|---|---|---|
| Instalación frontend | Pasó | `added 467 packages in 1m` |
| ESLint, máximo cero avisos | Pasó | `ESLINT_EXIT=0` |
| TypeScript frontend | Pasó | `TSC_EXIT=0` |
| Build Next con API relativa | Pasó | `✓ Compiled successfully in 5.4s` · `✓ Generating static pages using 13 workers (64/64) in 1634ms` · `┌ ○ /` |
| Selección editorial | Pasó | `ℹ tests 2` · `ℹ pass 2` · `ℹ fail 0` |
| Chromium, QA de portada | Pasó | `6 passed (6.3s)` con `playwright test portada.spec.ts --project=publico --workers=2`. El primer intento dejó parte de la portada visible al desplazar el área y obtuvo `Expected: true Received: false` para la pausa fuera de vista. La prueba final desplaza el área al inicio de la ventana. |
| TypeScript QA | Pasó | `> tsc --noEmit -p tsconfig.json` sin diagnósticos. El primer intento obtuvo `error TS2339: Property 'currentTime' does not exist on type 'SVGElement \| HTMLElement'`. Se tipó el elemento de vídeo. |
| Audit npm, umbral crítico | Pasó | `1 low severity vulnerability` (minimatch) |
| Gitleaks, índice | Pasó | `no leaks found` |
| Diff, índice | Pasó | `DIFF_EXIT=0` |
| pytest backend | No se ejecutó | Entrega limitada a la portada. Las pruebas de navegador usan fixtures del contrato público. |
| Semgrep y Trivy | No se ejecutó localmente | Los ejecutables no están disponibles en PATH. Las puertas remotas quedan a cargo del CI del PR. |

## ~~11-P-09~~ · Páginas públicas interiores sobre la portada

- [x] 27/12/2026. Kage corrigió la selección del proyecto `publico` de Playwright. Para reproducir, colocar el repositorio en una ruta terminada en `-publico` y ejecutar `npx playwright test --list` desde `qa`. Antes se repetían 20 casos de panel y portal por coincidir el sufijo de la ruta. Ahora se enumeran los mismos 71 casos que en una carpeta neutra. Con `--project=publico` se enumeran solo los 51 públicos. La prueba manual de #610 sigue enumerando los tres enlaces.
- [x] 27/12/2026. Para comprobar los tres enlaces en el sitio publicado, ejecutar **CI** manualmente con la opción `verificar_enlaces_publicos`. Por defecto está desactivada. El trabajo «Enlaces públicos en producción» usa Chromium anónimo y `qa/playwright.tactil.config.ts`, con un trabajador y sin reintentos. Cada toque a 390 × 844 debe producir un evento táctil de confianza, ir a la sección única y dejar el título estable y descubierto bajo la cabecera, sin errores de JavaScript ni desborde lateral.
  - Desde `qa`, `npx playwright test --config=playwright.tactil.config.ts --list` enumeró únicamente infraestructura, desarrollo y en-preparacion. `npm run typecheck` (tsc) pasó. Para dar por verificado el sitio publicado, comprobar los tres resultados en el registro del trabajo manual. El CI ordinario conserva la URL local.

- [x] 27/12/2026. Kage reforzó la comprobación de los enlaces de Servicios en `qa/e2e/publico/paginas.spec.ts`. En escritorio y con entrada táctil, cada destino debe tener un solo identificador en toda la página y ser una sección de `main`. Así se detecta, por ejemplo, una cabecera que comparte el identificador de la sección. TypeScript de QA terminó con código 0 y Playwright enumeró los cuatro casos. La prueba táctil en producción sigue pendiente.
- [x] 22/12/2026. Kage añadió tres pruebas de navegación táctil a 390 × 844 en `qa/e2e/publico/paginas.spec.ts`. Al tocar cada enlace de Servicios se comprueban el ancla de Proyectos, el título completo bajo la cabecera y el ancho de ambas páginas. TypeScript de QA terminó con código 0 y Playwright enumeró los tres casos. La comprobación en producción sigue pendiente porque el proceso local no arrancó (`spawn EPERM`).

- [x] 16/12/2026. Servicios conserva sus tres áreas y enlaza solo a secciones de Proyectos con casos visibles. Antes faltaba el destino de /proyectos#ciberseguridad. Kage comparó los enlaces y las secciones en los árboles JSX con componentes secundarios simulados. Coincidieron en los cuatro casos (5, 0, 1 y 6 proyectos). Regresión en qa/e2e/publico/paginas.spec.ts, «cada enlace de trabajos». TypeScript de QA devolvió qa_tsc=0 y Playwright listó Total: 1 test in 1 file.

- [x] Armazón común `PublicSite` con la cabecera y el pie de la portada. El enlace de la página actual lleva `aria-current`. En `/contacto` la cabecera omite «Agenda una reunión».
- [x] Servicios y proyectos agrupados en Ciberseguridad, Infraestructura y Desarrollo desde `lib/areas-publicas.ts`. Las anclas de cada proyecto se conservan. «Lo que hay que saber» pasa a «Alcance». El formulario de solicitud agrupa por área y sigue enviando el mismo id de servicio.
- [x] Logo móvil: la caja toma la proporción del logo oscuro (409 × 80). Ambos temas quedan a la misma altura y la caja no cambia al alternar. Por debajo de 361 px, «Ingresar» se muestra como icono con nombre accesible.
- [x] Póster con red limitada (400 kbit/s, 400 ms, 390 px): título a 551 ms, menú a 559 ms y póster a 6986 ms. El hueco de la escena está reservado desde el primer pintado, así que no hay salto de diseño.
- [x] ~~Hallazgo abierto: el póster de portada depende de la hidratación, porque el tema se resuelve en cliente.~~ Resuelto **sin tocar la garantía de 11-P-08**. El `<img>` de la portada sale del servidor con el hueco reservado y **sin `src`** —el servidor no sabe el tema—, y un guión en línea justo después lo resuelve durante el análisis del HTML, antes de pintar y sin esperar a React. Replica exactamente `preferences()`: `data-theme`, luego lo guardado, luego `prefers-color-scheme`. Pide **un solo activo**, nunca el oscuro en tema claro.

  Medido a 390 px con 400 ms de latencia y 50 kB/s, tres corridas, medianas:

  | Escenario | h1 | menú | póster | descargas | bytes | destello |
  |---|---|---|---|---|---|---|
  | claro por sistema | 545 ms | 555 ms | 5694 ms | 1 | 33 274 | no |
  | claro guardado | 521 ms | 526 ms | 5699 ms | 1 | 33 274 | no |
  | oscuro | 555 ms | 558 ms | 5652 ms | 1 | 31 892 | no |
  | movimiento reducido | 490 ms | 494 ms | 5617 ms | 1 | 31 892 | no |

  Frente a los 8007 ms de `develop`: **−29 %**, con una sola descarga y sin destello en ninguno de los cuatro escenarios. `portada.spec.ts:72` pasa sin tocarla.

  **Lo que se probó y se descartó, con números:**
  - *Póster neutro compartido.* No viable sin inventar una escena nueva: el claro son sólidos blancos con aristas grises y el oscuro sólidos navy con aristas claras. Un único activo que lea bien sobre los dos lienzos no es reexportar, es rediseñar.
  - *Precarga en la cabecera* (`<link rel="preload" as="image" fetchpriority="high">` con el tema resuelto antes del cuerpo). Bajó el póster a 5169 ms, pero **subió el h1 de 545 a 1798 ms**: en un enlace de 50 kB/s, una imagen de 32 KB con prioridad alta le roba ancho de banda al CSS que pinta el texto. Cambio neto a peor. Revertida.
  - *Pintar el oscuro desde el servidor* (PR #370, opción A). Más rápido —3857 ms— pero rompe la garantía: dos descargas (65 166 B) y destello de 0,6 a 0,8 s en tema claro.
- [x] ~~Hallazgo abierto: la captura y el vídeo de «Plataforma de gestión de Ninja Tech» en `/proyectos` muestran la portada anterior, con «pymes» y las líneas internas.~~ Captura renovada. `public/proyectos/plataforma.jpg` pasa de 88 235 a 63 007 bytes, 1280×720, tomada de la portada fusionada en #364 con tema oscuro y movimiento reducido. Ya no aparecen «pymes», «Ninja Sec» ni «Ninja Dev»: muestra la marca única y las tres áreas. **El hallazgo nombraba un vídeo que no existe**: ningún proyecto de `lib/portafolio.ts` declara el campo `video`, y `plataforma-ninjasec` tiene un solo medio, `vista.src`. `vista.alt` no cambia porque sigue describiendo la captura.

- [x] Tres menores de la revisión UI/UX del 2026-12-09, corregidos juntos:
  - **Aviso de pestaña nueva.** Los enlaces con `target="_blank"` sacan la flecha ↗ del nombre accesible (pasa a `aria-hidden`) y añaden un texto solo para lectores de pantalla. Se corrigió también `components/public/site-footer.tsx`, que tenía el mismo defecto: sin eso la prueba nueva no comprobaba nada.
  - **Estilos en línea retirados.** `proyectos/page.tsx` (tamaño del *pill*) y los dos de `page.tsx` pasan a clases. Mismos valores: `0.72rem`, `12px` y `20px`. Utilidad `.solo-lectores` nueva en `home.css`, que importan las dos vistas.
  - **`<video>` del caso con proporción estable.** `video.proyecto__vista { aspect-ratio: 16 / 9 }`. Lleva `preload="none"`, así que sin alto intrínseco colapsaba a 0 y empujaba el resto al cargar. Ruta latente: ningún proyecto declara `video` hoy.
- [x] Prueba `todo target=_blank del sitio público anuncia la pestaña nueva`, en `qa/e2e/publico/paginas.spec.ts`. **Lee el código, no la página, a propósito:** el sitio público no pinta hoy ni un solo enlace externo — `portafolio.ts` no declara `enlaces` en ningún proyecto y las cinco entradas de `REDES` tienen la URL vacía —, así que una aserción sobre el DOM recorrería cero elementos y pasaría sin comprobar nada. Comprobado en los dos sentidos: al quitar el aviso del pie, falla nombrando el archivo. La prueba también falla si alguien deja el sitio sin ningún `target="_blank"`, para que no se vuelva vacía en silencio.

- [x] **Correccion sobre lo anterior, encontrada por una QA independiente, no por mi.** En la primera version `.solo-lectores` quedo anidada dentro de `.home-consulting`, en `home.css`. Las paginas que pintan `SiteFooter` a traves de `PublicPageShell` -`/clave` entre ellas- no importan esa hoja ni tienen ese contenedor, asi que el aviso «(se abre en una pestaña nueva)» se veia como texto normal: `clip-path: none`, 224x21 px, `position: static`. La utilidad pasa a `app/globals.css` como regla global, con los mismos valores.
- [x] Prueba de NAVEGADOR nueva, 8 casos: `/clave` y `/proyectos`, a 390 y 1440 px, en claro y oscuro. Inyecta en el pie un enlace con la misma estructura que el real -hoy no se pinta ninguno, porque las cinco entradas de `REDES` tienen la URL vacia- y comprueba `clip-path: inset(50%)`, 1x1 px, `position: absolute` y que el nombre accesible sigue diciendo «se abre en una pestaña nueva». Verificada en los dos sentidos: con el estado de 6fd027e falla con `Expected "inset(50%)" / Received "none"`; con la correccion, 45 passed.

- [x] **Fusionado en `develop` en `e2c74e9` (#369)**, con los **ocho controles del CI en verde**: GitFlow / origen, Backend tests, Frontend build, Contrato OpenAPI, E2E · Playwright, Security / Gitleaks, Security / Semgrep CE y Security / Trivy filesystem. El fallo de `/clave` lo detectó un **QA independiente sobre `6fd027e`**, no la revisión propia: la prueba que existía entonces leía el código y comprobaba que el aviso existiera, no que estuviera realmente oculto, que es una propiedad del navegador. De ahí la prueba de navegador del commit siguiente.

| Puerta local | Estado | Salida o motivo |
|---|---|---|
| ESLint, máximo cero avisos | Pasó | `ESLINT_EXIT=0` |
| TypeScript frontend | Pasó | `TSC_EXIT=0` |
| Build Next con API relativa | Pasó | `✓ Compiled successfully in 3.8s` · `✓ Generating static pages using 13 workers (64/64) in 1801ms`. Un primer build en Git Bash convirtió `/api/v1` en una ruta de Windows. Se repitió con `MSYS_NO_PATHCONV=1`. |
| Chromium, suite pública | Pasó | `35 passed (35.7s)`: 12 de `paginas.spec.ts`, 6 de `portada.spec.ts` y 17 de `humo.spec.ts`. Se usó un backend desechable (uvicorn en 127.0.0.1:8124 con SQLite temporal) y el rewrite previsto, con `BACKEND_INTERNAL_URL=http://127.0.0.1:8124`. Primera corrida: `32 passed`, `3 failed`. Fallaban las tres pruebas del proxy (`apiRequestContext.get: Timeout 10000ms exceeded`) porque el rewrite apuntaba al valor por defecto `http://backend:8024`, que fuera de Docker no resuelve (`ENOTFOUND`, 500 tras 3-7 s). Con el backend levantado y a través del proxy: `/api/v1/clients/` → 401 `application/json`; `/api/v1/clients` → 307 `Location: /api/v1/clients/`. No se cambió código ni pruebas. |
| Audit npm, umbral crítico | Pasó | `1 low severity vulnerability` |
| Gitleaks, índice | Pasó | `no leaks found` |
| Diff, índice | Pasó | `DIFF_EXIT=0` |
| pytest backend | No se ejecutó | El cambio solo toca el frontend y las pruebas. |
| Semgrep y Trivy | No se ejecutó localmente | Los ejecutables no están en el PATH. Quedan a cargo del CI del PR. |

## Comercial · Servicios y soluciones

| Pendiente | Trabajo | Evidencia |
| --- | --- | --- |
| ~~11-P-10~~ | Separar catálogo y solicitudes. Asignar un área activa una sola vez, convertir en proyecto y restringir las relaciones según acceso. | ✅ [Pruebas y alcance](COMERCIAL.md) |

### Bloque 03 · Aliado sin asignaciones de proyecto

Si la navegación del portal está habilitada y tiene al menos un vínculo de servicio sin contratos, el aliado consulta únicamente sus servicios. Se conservan vacíos los permisos de navegación de proyectos y las líneas. La ficha deja de mostrar la oferta si se desvincula el perfil.

| Verificación | Estado | Evidencia |
| --- | --- | --- |
| Capacidades, portal de aliados y menú | Pasó | `24 passed, 2 warnings in 22.84s` |
| Inicio personal | Pasó | 20 pruebas Node, ESLint y TypeScript con salida 0 |
| Chrome en entorno local aislado | Pasó | Cuenta de aliado de prueba sin proyecto en 390 px y cuenta de colaborador en 1280 px. Ambas ven su paquete vinculado, sin desbordamiento horizontal |
| Producción | No se ejecutó | Corrección independiente en borrador |

### Bloque 03 · Capacidades y vista personal (#630)

El colaborador consulta sus vínculos en Mi trabajo y el aliado en Mis proyectos. Solo se muestran servicios activos y vigentes vinculados a la persona, con requisitos y niveles propios si Formación está habilitado. El reinicio conserva requisitos del catálogo y vacía asignaciones personales.

| Verificación local | Estado | Evidencia |
| --- | --- | --- |
| Reinicio, capacidades y módulos por persona | Pasó | `78 passed, 4 warnings in 322.17s` en contenedor aislado |
| Catálogo e inicio personal | Pasó | `33 passed` en Node, ESLint y TypeScript con código de salida 0 |
| Despliegue | No se ejecutó | El alcance termina en develop |

### Bloque 04 · Comercial

- En **Solicitudes y cotizaciones → Nueva solicitud**, el equipo con lectura de Servicios elige trabajo a medida o ficha de catálogo. Puede enlazar una solicitud previa del mismo cliente y oferta si está abierta y sin proyecto. La relación es única.
- El borrador sugiere partidas en base al paquete, conserva unidades y meses, y requiere definir el precio. La puesta en marcha y la renovación cotizada se incluyen. Una partida opcional se presenta por separado, se excluye de la base imponible y no pasa a la orden. Su contratación exige cambiar la propuesta.
- El servidor valida la versión al enviar. Si el catálogo cambió se debe marcar **Actualizar la ficha del catálogo al guardar**, revisar las partidas conservadas y obtener de nuevo la aprobación cuando corresponda. La cotización enviada mantiene su ficha y condiciones en el portal y el PDF. Los identificadores de solicitudes internas y las referencias privadas quedan fuera de la ficha.
- Migración `20261229_03` sobre `20261229_02`. Las propuestas anteriores mantienen sus importes y reciben la clasificación base. Se probó la reversión solo en una base desechable. Una reversión en uso eliminaría los nuevos vínculos, fichas y clasificaciones.

| Verificación | Estado | Evidencia |
| --- | --- | --- |
| Catálogo, revisión, PDF, flujo, accesos y estados de orden | Pasó | `60 passed, 2 warnings in 187.77s`, SQLite aislado |
| Catálogo, cotizaciones, equipo y ficha de cliente | Pasó | 52 pruebas Node, 0 fallos. ESLint y TypeScript con salida 0 |
| PostgreSQL y Chrome local | Pasó | Migración a 20261229_03 en base nueva. Superadmin creó solicitud y envió al portal una cotización de cinco cuentas por doce meses. A S/ 20 cada una con IGV, total S/ 118. El opcional de S/ 50 se mostró aparte en la vista cliente a 390 px sin desbordamiento |
| Producción | No se ejecutó | Borrador para develop, datos ficticios, correo saliente deshabilitado |

### Bloque 05 · Expediente de entrega

| ID | Criterio | Estado |
| --- | --- | --- |
| ~~11-P-11~~ | Preparar la entrega por orden y proyecto, registrar evidencias con versión y solicitar una segunda firma independiente | Implementado en rama de revisión |

**Recorrido de prueba.** En **Órdenes de trabajo**, abre una orden nacida de una cotización aprobada. Vincula un proyecto del mismo cliente. Abre **Expediente de entrega** debajo del proyecto. Se proponen las cantidades y partidas contratadas. Confirma el alcance, la versión del artefacto y el perfil. Guarda el primer borrador aunque falten evidencias.

| Perfil | Requisitos iniciales |
| --- | --- |
| Web simple | Alcance, despliegue, pruebas, reversión y acta de entrega |
| TI gestionado | Los anteriores más arquitectura, manual de operación, solicitud de cambio y ventana autorizada |
| Cloud | TI gestionado más comunicaciones, cuenta y costos, monitoreo y recuperación |
| TI y operación industrial | TI gestionado más comunicaciones, segmentación, FAT/SAT y acta de planta independiente con conformidad del cliente |

- **Soporte** añade el acuerdo de servicio. **Agregar requisito** permite ampliar la lista. Una excepción se justifica en los requisitos que la admiten y queda sujeta a la aprobación del expediente completo.
- **Ver documentos del proyecto** abre la pestaña de documentos. Se admiten versiones verificadas, activas, habilitadas, vigentes y sin cambios solicitados por el cliente. **Actualizar evidencias** vuelve a consultar sus versiones. Si un documento deja de estar disponible, vuelve a elegirlo o déjalo pendiente.
- Un plan aprobado conserva la referencia a su plantilla y revisión. Sus pasos obligatorios deben estar resueltos. Un despliegue enlazado debe coincidir con cliente, proyecto y versión, con resultado correcto y prueba de humo registrada.
- Solo administración con acceso efectivo a la orden, al proyecto y a la cotización. Se valida también el permiso de Servicios si hay ficha vinculada y el de las fuentes operativas si se usan. Una persona diferente de la que preparó la revisión debe aprobarla. La escritura requiere permiso de edición en Órdenes y Proyectos.
- Una edición crea una versión nueva. Un cambio de evidencia o plan invalida la vigencia de la firma al consultar o aprobar. Las revisiones guardadas conservan sus referencias, fechas y firmantes. El enlace abre el documento del proyecto y su historial, no copia el archivo.
- La aprobación es documental. La conformidad del cliente para el acta industrial no acredita por sí sola su cargo en planta. El equipo debe verificar la autoridad de quien firma. La ejecución, los permisos operativos y la autorización de una intervención permanecen en sus procesos propios.
- Migración `20261229_04` sobre `20261229_03`. Revertir elimina los expedientes, por lo que el ensayo de reversión se hizo antes de crear la primera entrega en una base local desechable.

| Verificación local | Estado | Resultado |
| --- | --- | --- |
| Accesos, aislamiento, órdenes, proyectos y entrega | Pasó | `144 passed, 5 warnings in 802.19s` en SQLite aislado. Sobre develop con #633 se repitieron entrega y capacidades tras ajustar la conformidad opcional. `10 passed, 2 warnings in 47.18s` |
| Interfaz y fechas | Pasó | Regresiones de órdenes, proyectos y portal. Tres pruebas de expediente en cada zona (Lima, UTC, Madrid). `tests=0 eslint=0 tsc=0` son los códigos de salida |
| Migración en PostgreSQL | Pasó | `Running downgrade 20261229_04 -> 20261229_03`, `Running upgrade 20261229_03 -> 20261229_04`, `20261229_04 (head)` |
| Chrome local | Pasó | Datos ficticios, 390 y 1440 px en claro y oscuro, apertura por teclado. Administrador preparó cinco evidencias y superadmin aprobó la segunda versión. Al editar el artefacto se conservó la firma anterior y la tercera versión quedó pendiente. Se abrió el documento desde su referencia. Un 503 simulado conservó el borrador, Reintentar recuperó la lectura y un 403 retiró el contenido |
| Producción y correos | No se ejecutó | Pruebas aisladas, sin acciones sobre sistemas externos |

## Bloque 06 · Validación comercial previa a la integración

Datos ficticios y dos organizaciones en local. La orden de prueba se abrió desde **Órdenes de trabajo → Proyectos vinculados → Expediente de entrega**. La validación corresponde a la rama del PR [#634](https://github.com/marksato13/ninjatech-py-plataforma/pull/634). La integración y el despliegue siguen pendientes de autorización.

| Prueba | Estado | Evidencia |
| --- | --- | --- |
| Cotización extensa antes del ajuste | Falló | La partida en el índice 7 quedó incompleta. Faltaban otras 91 partidas al recortar el alcance a 2 000 caracteres |
| Del paquete al historial después del ajuste | Pasó | `test_quote_catalog.py` y `test_order_delivery.py` dieron `10 passed, 2 warnings in 55.19s`. Se mantiene el nombre emitido aunque cambie el catálogo, con cinco cuentas por doce meses. De cien partidas, se guardan las 99 contratadas y se excluye la opcional. El expediente no contiene referencias privadas |
| Límite y persistencia | Pasó | El editor y la API admiten 32 000 caracteres. Con 32 001, el editor avisa y bloquea el guardado, y la API devuelve 422. En PostgreSQL y Chrome se guardaron las 99 partidas de una segunda orden ficticia, se recargó la página y coincidieron los 7 820 caracteres del historial |
| Autorización en la API | Pasó | Administrador y superadmin con permisos efectivos reciben 200. Cliente, colaborador y aliado reciben 403 al consultar, guardar y aprobar. Una cuenta de administración de otra organización recibe 404 en las tres acciones |
| Sesiones en Chrome | Pasó | A 390 y 1 440 px. El administrador puede revisar la versión preparada por superadmin. El autor no puede firmarla. El cliente y el aliado regresan a su portal. El colaborador sin asignación ve el estado de orden no disponible. Ninguno de estos tres perfiles ve el expediente |
| Sitio público | Pasó | Siete rutas en Chrome sin sesión a ambos anchos, con navegación por teclado y sin contenido de los expedientes. Inicio, nosotros, servicios, proyectos, contacto e ingreso devolvieron 200. El enlace de agenda llegó a contacto y conservó el origen de campaña |
| Interfaz y recuperación | Pasó | Cuatro pruebas de expediente en cada zona (Lima, UTC y Madrid), incluido el estado de error de red y el retiro de información al perder acceso. `tests=0 eslint=0 tsc=0` |
| Base de datos | Pasó | PostgreSQL local en `20261229_04 (head)`. Se reutilizó el ensayo de reversión del bloque 05 realizado antes de crear datos. Este ajuste no cambia tablas |
| Producción, correos externos y ejecución del pase | No se ejecutó | Fuera del alcance de la validación local |

Para repetir la comprobación, emitir una cotización con 99 partidas de cinco cuentas cada una y una opcional. Aceptarla desde el portal del cliente, vincular un proyecto del mismo cliente y abrir el expediente. Confirmar que el texto incluye la última sede y excluye el opcional. Guardar un borrador, volver a entrar y cotejar cada línea de la versión guardada. La falta de evidencias debe impedir su aprobación.

### Selección de proyectos y ejemplo del Paquete Fundador

En **Elegir proyectos**, quien puede editar la orden y sus proyectos, y consultar Servicios y Cotizaciones, ve si el proyecto coincide con el servicio cotizado. Cuando ambos tienen servicios distintos se puede enlazar para seguimiento y la pantalla anticipa que el expediente requiere un proyecto compatible. Si falta una de las referencias, la lista se mantiene neutral. La API vuelve a validar la relación al abrir el expediente. Los proyectos ya vinculados se mantienen al cancelar o perder conexión.

| Comprobación | Estado | Resultado |
| --- | --- | --- |
| Órdenes, permisos, cotizaciones y vínculos | Pasó | `28 passed, 2 warnings in 132.55s`. El cliente no recibe el campo de comparación. El técnico asignado y el administrador con un módulo bloqueado no reciben el identificador |
| Interfaz | Pasó | `pass 44`, `fail 0` y `tests=0 eslint=0 tsc=0` en las pruebas de expediente, avisos, equipo y portal. En Chrome local se distinguieron cuatro proyectos del cliente, uno coincidente, dos de otro servicio y uno sin ficha. Teclado y cancelación, 390 y 1 440 px en claro y oscuro. Un 503 simulado permitió reintentar, la lista vacía conservó el vínculo y la recuperación volvió a mostrar las cuatro opciones |
| Ejemplo interno de Desarrollo | Pasó | Cotización aceptada con siete componentes y un soporte opcional excluido de la orden. Cinco cuentas por doce meses. Vínculo, retiro y nueva vinculación de colaborador y aliado sin acceso al expediente. Borrador inicial y segunda versión con cinco documentos de ejemplo, firmada por otra cuenta. El enlace privado y la ficha interna quedaron fuera del catálogo público |
| Sistemas externos | No se ejecutó | Importes y referencias ficticios. Sin aprovisionar dominios, cuentas ni alojamiento, sin correo saliente ni cambios en producción |

## 11-P-12 · Preparación comercial y diagramas de paquetes

| Código | Compromiso | Estado |
| --- | --- | --- |
| ~~11-P-12~~ | Distinguir oportunidades de aprendizaje, pilotos y servicios disponibles. Mostrar qué integra cada paquete. | Integrado en #639 |
| 11-P-13 | Preparar el paquete de la biblioteca con fichas nuevas o existentes, cantidades y plazos reales. | En revisión |

La biblioteca es una fuente de fichas editables. Contiene 47 propuestas en seis áreas, ocho paquetes y nueve metas de formación. Es una selección de trabajo, no una acreditación ni una lista de servicios vendidos. Filtra por área, preparación, tipo, herramienta o texto. Antes de ofertar, revisa alcance, preguntas, forma de cotizar y evidencia de entrega.

- **En formación** requiere una meta verificable. Al preparar una ficha desde una meta, se crea inactiva y privada. Registra las habilidades y personas que se necesitan en Capacidades.
- **En piloto** permite organizar la validación interna. **En pausa** conserva la ficha. Ambos quedan sin publicación.
- **Disponible** permite preparar la oferta comercial. Para mostrarla en la web, se debe seleccionar la publicación y aprobar la revisión. Las herramientas del equipo y metas internas no forman parte del contenido público.
- Los diagramas de biblioteca son ejemplos. En el editor la composición nace de vínculos reales, con cantidad, unidad, duración y herramientas del servicio. Un nombre parecido no vincula fichas de forma automática. La organización y la línea deben coincidir y los componentes deben ser individuales y activos.

| Verificación | Estado | Evidencia |
|---|---|---|
| Compatibilidad del catálogo inicial | Falló y se corrigió | `test_de_borrador_a_la_web_con_aprobacion_auditada` detectó valores implícitos en dos campos. Se preservaron los valores ausentes y se repitió sin modificar la prueba. |
| Catálogo, sistemas, permisos y calendario | Pasó | `54 passed, 3 warnings in 35.44s` y otra selección con `45 passed, 2 warnings in 112.18s`. Hay casos comunes entre ambas ejecuciones. |
| Interfaz | Pasó | `tests 36`, `pass 36`, `fail 0`, `tsc=0`, `eslint=0` |
| Chrome local | Pasó | `ofertas 47`, `metas 9`, `fundador 7`, `paquete 1440 exceso 0`, `paquete 390 exceso 0` |
| Nueva ficha sin repositorio | Falló y se corrigió | `Cannot read properties of undefined (reading 'length')`. Se inicializó la lista de repositorios en todas las propuestas. |
| Visibilidad | Pasó | `PASS alta interna de meta` y `PASS formación a piloto con revisión. No aparece en la web.` |
| Aprovisionamiento externo | No se ejecutó | Las tarjetas y los diagramas no contratan licencias, envían mensajes ni activan productos. |

### Compatibilidad del editor y aislamiento de pruebas

- El primer CI falló con `response-optional-property-added` en la composición cerrada del catálogo. Se conservaron los campos y el nombre de `OfferDetails`. Las versiones devuelven los datos de preparación al lado de la composición. Un editor que omita esos datos conserva los valores previos. Verificación local frente a develop con oasdiff de CI · `No breaking changes to report, but the specs are different.`
- La primera suite completa encontró `UNIQUE constraint failed: organizations.name`. El caso de aislamiento de mantenimiento crea una empresa ficticia con nombre y slug únicos. Ejecución local conjunta de estimación, mantenimiento y regresiones · `57 passed, 3 warnings in 29.98s`. Interfaz · `pass 36`, `fail 0`, `tsc=0`, `eslint=0`.

## 11-P-13 · Crear o vincular desde la biblioteca

El alta admite una lista opcional de componentes. Se validan los identificadores en la organización y línea antes de insertar, se conserva el orden y se registran los identificadores creados y vinculados en la auditoría del paquete. El cambio reutiliza la composición versionada y no requiere migración.

| Comprobación local | Resultado | Evidencia |
|---|---|---|
| Alta parcial, duplicados, roles, formación y catálogo público | Falló antes del cambio y pasó después | Ambas pruebas de `test_alta_paquete.py` detectaron el fallo. Pasaron 59 pruebas con la selección de servicios, mantenimiento, estimación y sistemas. |
| Interfaz | Pasó | 37 pruebas de catálogo, composición, edición y mantenimiento. TypeScript y ESLint de los archivos tocados sin errores. |
| Chrome con datos sintéticos | Pasó | 1440 y 390 px sin desborde. Se conserva el formulario tras un 503 simulado. En el editor aparecen 5 buzones, los plazos de 12 meses y las herramientas. Tras recargar se recuperó el paquete desde En piloto y se pudieron vincular sus siete componentes en otra preparación. |
| Activación comercial de la oferta | No se ejecutó | Requiere evaluar la capacidad y el alcance. El despliegue no publica fichas nuevas por sí mismo. |
