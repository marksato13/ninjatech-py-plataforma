# Implementación — Módulo Catálogo de Equipos de Red

> [Plan y alcance](../PLANIFICACION/29-MODULO-CATALOGO-EQUIPOS.md) · Creado el 2026-08-05 · Revisado el 2026-12-14 en `5ec0a0f` (33-P-12).

**P1 y P2 integradas (#85).** Las mejoras de búsqueda y recuento por filtro se detallan en las filas 8 y 9. **P3 y P5 completas.** La [ficha del modelo](../../PY-MK/frontend/src/app/%28admin%29/dashboard/catalog-devices/%5Bid%5D/page.tsx) muestra las coincidencias con el inventario. El informe y las alertas usan el vínculo persistente cuando existe.

---

## ✅ P1 — Catálogo con filtros facetados

| # | Requisito | Estado | Notas |
|---|-----------|--------|-------|
| 1 | Modelo `CatalogDevice` con specs completas | ✅ | `db/models/catalog_device.py` — sin `organization_id`, catálogo global (mismo criterio que `Skill`/`DocType`/`Role`) |
| 2 | Migración Alembic | ✅ | `20260809_03_catalog_devices.py` |
| 3 | `slug` único e inmutable | ✅ | `UniqueConstraint`; `CatalogDeviceUpdate` ni siquiera expone el campo `slug` — no hay forma de mandarlo por `PUT` |
| 4 | `GET /catalog/devices` con filtros combinables | ✅ | `modules/device_catalog/routers/router.py` — brand, category, subcategory, osi_layer, segment, lifecycle_status, poe, stackable, rack_mountable, managed, `q` (búsqueda libre por marca/modelo/tags) |
| 5 | CRUD restringido a admin y super_admin | ✅ | Lectura: super_admin/admin/collaborator. Escritura: super_admin/admin |
| 6 | Carga inicial de prueba | ✅ | Ampliado de 4 a 22 modelos (issue #85) — Cisco, MikroTik, Ubiquiti, Fortinet, Juniper, Aruba, Huawei, TP-Link, Synology, APC, Dell — cubre las 8 categorías del doc de planificación y los vendors ya presentes en NetDoctor/integraciones. Sigue sin ser un catálogo real completo (no es el objetivo de este módulo). |
| 7 | Página `/dashboard/catalog-devices` | ✅ | `app/(admin)/dashboard/catalog-devices/page.tsx` (#85) |
| 8 | Filtros facetados con conteo por faceta | 🟡 **Parcial** | Filtros combinables sí (marca, categoría, ciclo de vida, PoE, gestionable); conteo por faceta individual (cuántos resultados tendría cada opción del filtro) no implementado — no lo pide ningún criterio de aceptación concreto, queda como mejora futura si se necesita. |
| 9 | Búsqueda difusa por marca, modelo y tags | 🟡 **Parcial** | El backend usa `ilike` (substring, no difusa de verdad tipo Fuse.js) — suficiente para el volumen actual del catálogo. |
| 10 | Cards con badge de `lifecycle_status` | ✅ | Badge de color por `active`/`eos`/`eol` en cada card del listado. |

Validado con `tests/test_catalog_devices.py`: filtros combinados, filtro por `lifecycle_status`, slug duplicado rechazado (400), slug no cambia aunque se mande en el `PUT`, colaborador consulta pero no crea (403).

## ✅ P2 — Ficha y enlaces (issue #85, 2026-08-10)

| # | Requisito | Estado | Notas |
|---|-----------|--------|-------|
| 11 | Modelo `CatalogDeviceLink` con 5 tipos de enlace | ✅ | `db/models/catalog_device_link.py` — `datasheet`/`config_manual`/`firmware`/`eol_notice`/`security_advisory` (validación de valor libre en `link_type`, no un `Enum` de Postgres — mismo criterio pragmático que otros campos "tipo" de la plataforma) |
| 12 | Campo `archive_url` (respaldo Wayback) | ✅ | Campo existe y se acepta en `POST /links`; no hay verificación automática de enlaces caídos todavía — eso es P5 |
| 13 | Modelo `CatalogDeviceSummary` — resumen propio | ✅ | `db/models/catalog_device_summary.py`, único por modelo (`UniqueConstraint`), editable por super_admin/admin/collaborator (igual que dice el doc de planificación en § Acciones disponibles — más permisivo que la edición del modelo en sí, que es solo admin) |
| 14 | Página de ficha con specs, enlaces y resumen | ✅ | `app/(admin)/dashboard/catalog-devices/[id]/page.tsx` |
| 15 | **Verificar que NO se alojan PDFs de fabricantes** | ✅ 🔴 | `CatalogDeviceLinkCreate` solo acepta `url`/`archive_url` (texto), no hay ningún endpoint de subida de archivos en este módulo — estructuralmente imposible rehospedar un PDF aquí |
| 16 | Cita de la fuente en cada resumen | ✅ 🔴 | Campo `source_note`, con placeholder en el formulario del frontend recordándolo |

## ✅ P3 — Cruce con inventario

| # | Requisito | Estado | Notas |
|---|-----------|--------|-------|
| 17 | Campo `catalog_device_id` en `devices` (nullable) | ✅ | La migración `20261222_09` agrega una clave foránea opcional e indexada. PostgreSQL impide borrar modelos referenciados. |
| 18 | Vinculación automática por marca + modelo | ✅ | La carga inicial y las altas o cambios de marca y modelo vinculan solo coincidencias completas y únicas. Se ignoran mayúsculas y espacios al inicio y al final. |
| 19 | Número de instancias en la ficha del modelo | ✅ | La ficha cuenta equipos dentro del alcance autorizado. Usa primero el vínculo guardado y, si falta, una coincidencia única por marca y modelo. |
| 20 | ~~**Alerta de EOL sobre el inventario del cliente**~~ | ✅ | Las alertas requieren un vínculo guardado o una coincidencia única, una fecha de fin de vida y un enlace válido `eol_notice`. Requieren acceso a Dispositivos y Catálogo. |
| 21 | ~~Alerta anticipada 6 meses antes del EOL~~ | ✅ | El corte es la fecha de Lima y el horizonte incluye el último día del sexto mes si ese mes es más corto. |
| 22 | ~~Informe de renovación por cliente~~ | ✅ | Dispositivos → Inventario. El informe por cliente se puede guardar en HTML e imprimir. Separa los casos vencidos, próximos, posteriores, sin evidencia, ambiguos y sin coincidencia. |

### Evidencia del vínculo persistente

El informe y su exportación distinguen vínculo guardado, coincidencia calculada y modelo sin identificar. Un modelo renombrado conserva la relación por ID. Si dos modelos coinciden y el equipo no tiene vínculo, queda sin asignar y no genera alerta por ese cruce. El recorrido es de solo lectura y no consulta equipos ni fabricantes.

- ✅ Regresión de catálogo, renovación, garantía y alertas: `33 passed, 1 skipped, 2 warnings in 14.74s`.
- ✅ Pruebas nuevas de carga inicial, alcance, colección, cambios de marca y modelo, renombre y borrado restringido: `8 passed, 2 warnings in 10.85s`.
- El primer CI detectó que una prueba de alcance aún llamaba al conteo con marca y modelo. Se actualizó para comprobar el alcance con el ID de catálogo. La regresión repitió el caso con un resultado de 23 pruebas aprobadas.
- ⏭️ PostgreSQL local no se ejecutó porque Docker no estaba activo. El CI verifica la cadena de migraciones con PostgreSQL efímero.

## ✅ P4 — Comparador

| # | Requisito | Estado | Evidencia |
|---|-----------|--------|-----------|
| 23 | Selección de hasta 4 modelos | ✅ | El [catálogo](../../PY-MK/frontend/src/app/%28admin%29/dashboard/catalog-devices/page.tsx) conserva la selección al buscar o filtrar. Desde dos modelos permite comparar. Al llegar a cuatro se puede quitar uno, elegir otro o vaciar la selección. |
| 24 | Tabla comparativa con diferencias resaltadas | ✅ | El [comparador](../../PY-MK/frontend/src/app/%28admin%29/dashboard/catalog-devices/comparison-dialog.tsx) identifica cada diferencia con texto y color. «Solo diferencias» acorta la tabla. El desplazamiento interno mantiene visibles los encabezados. |
| 25 | Export del comparativo a PDF | ✅ | «Imprimir o guardar PDF» abre la impresión del navegador. Elegir «Guardar como PDF» para obtener la tabla visible en A4, con todos los modelos seleccionados. |

### Verificación local de 29-P4 · 2026-12-16

Base `982cc83`. La comparación usa las [especificaciones del listado](../../PY-MK/frontend/src/app/%28admin%29/dashboard/catalog-devices/comparison.ts) con los permisos existentes. Se omiten las características vacías en todos los modelos y se distinguen los valores cero, «No» y «Sin dato». La [impresión local](../../PY-MK/frontend/src/app/%28admin%29/dashboard/catalog-devices/print-comparison.ts) incluye solo la tabla de especificaciones y sus encabezados. No consulta el inventario, las fichas ni documentos de fabricantes.

| Control | Estado | Salida o motivo |
|---|---|---|
| [Pruebas de comparación](../../PY-MK/frontend/tests/catalog-comparison.mjs) · `node --test tests/catalog-comparison.mjs` | ✅ Pasó | `ℹ tests 6` · `ℹ pass 6` · `ℹ fail 0` · `ℹ skipped 0` · `NODE_EXIT=0` |
| ESLint dirigido con `--max-warnings 0`, TypeScript con `--noEmit --incremental false` y `git diff --check` | ✅ Pasó | `ESLINT_EXIT=0` · `TSC_EXIT=0` · `DIFF_EXIT=0` |
| Playwright con Chromium, cinco modelos ficticios y el listado simulado | ✅ Pasó | `Dos modelos tras filtrar, apertura por teclado y retorno del foco correctos` · `Límite de cuatro, quitar y volver a elegir correctos` · `18 características, 5 diferencias y desplazamiento interno con encabezado fijo` |
| Anchos de 1150, 390 y 320 px, ancho visible y desplazable del diálogo y su contenido | ✅ Pasó | `[958, 958, 918, 918]` · `[365, 365, 341, 341]` · `[299, 299, 275, 275]` |
| Primera simulación de fallo de impresión | ❌ Falló | `Page.evaluate: Error: Fallo de prueba`. La prueba ejecutó la función simulada al instalarla. Se corrigió el montaje antes de reintentar. |
| Primera extracción del texto del PDF completo | ❌ Falló | `AssertionError` al buscar «Precio referencial» en una sola línea. La celda ocupa dos líneas. Se normalizaron los espacios y se revisó la página renderizada. |
| PDF A4 de la tabla completa y filtrada con Chromium, a partir del documento de impresión aislado | ✅ Pasó | `PDF A4 generado en memoria 1 página, 5 filas` · `PDF A4 generado en memoria 1 página, 18 filas` · `Impresión aislada, reintento correcto, sin instancias ni consultas adicionales` · `Selección vacía, 0 solicitudes de red` |
| Cuadro de impresión del sistema, compilación completa, suites generales, seguridad y CI | ⏭️ No se ejecutó | Verificación local del componente y el documento imprimible, con la función de impresión del navegador simulada. Sin cambios de API ni servicios reales. |

## ✅ P5 — Mantenimiento de enlaces

| # | Requisito | Estado | Evidencia |
|---|-----------|--------|-----------|
| 26 | Job de verificación periódica de URLs | ✅ | [`link_check.py`](../../PY-MK/backend/app/modules/device_catalog/link_check.py): proceso aparte con `--enable`, diario en hora de Lima o `--once` para cron. Además, `POST /catalog/devices/{id}/links/{link_id}/check` comprueba uno al momento (solo administración). |
| 27 | Marca de enlace caído sin eliminarlo | ✅ | Columna `broken_since` (migración `20261222_11`). Conserva la primera fecha de caída y vuelve a vacío cuando el enlace responde. 401, 403 y 429 no cambian la marca: el fabricante bloquea robots y eso no prueba nada. |
| 28 | Sugerencia automática del respaldo en archivo web | ✅ | Si cae y no hay respaldo, se propone `https://web.archive.org/web/<url>`. Un respaldo puesto a mano nunca se pisa. |
| 29 | `last_checked_at` visible en la ficha | ✅ | La [ficha](../../PY-MK/frontend/src/app/%28admin%29/dashboard/catalog-devices/%5Bid%5D/page.tsx) muestra la última comprobación en hora de Lima, la marca de caído, el enlace a la copia y el botón «Comprobar». |

**Seguridad.** El verificador sale a internet, así que solo visita `http` y `https`, y cada salto, también las redirecciones, debe resolver a direcciones públicas: `localhost`, la red interna y `169.254.169.254` no se visitan nunca. El alta de enlaces rechaza otros esquemas (`javascript:`, `file:`, `ftp:`). El registro del barrido solo guarda recuentos, nunca URLs.

**Activación.** El barrido diario no arranca solo. Para encenderlo en un servidor hay que lanzar `python -m app.modules.device_catalog.link_check --enable` (o `--enable --once` desde cron) dentro del contenedor del backend. Esa decisión es del responsable del servidor.

### Verificación local de 29-P5 · 19 de diciembre de 2026

| Puerta | Resultado y evidencia |
|---|---|
| Pruebas nuevas | ✅ Pasó. `test_catalogo_enlaces_29_p5.py` y `test_catalog_device_detail.py`: `35 passed in 1.52s`. DNS y HTTP simulados: ninguna prueba sale a internet. |
| Suite backend completa | ✅ Pasó. `1901 passed, 1 skipped in 306.62s (0:05:06)`, Python 3.13 y SQLite descartable. |
| Migración en PostgreSQL 16 efímero | ✅ Pasó. `test_alembic_bootstrap.py`: `2 passed in 8.08s`; además `upgrade head`, `downgrade 20261222_10` y `upgrade head` dejan la columna `broken_since`. |
| Compilación con `NEXT_PUBLIC_API_URL=/api/v1 npm run build` | ✅ Pasó. `✓ Compiled successfully in 5.7s`, `Finished TypeScript in 22.4s`, `✓ Generating static pages using 3 workers (70/70)`. |
| ESLint de la ficha y del cliente API con `--max-warnings 0` | ✅ Pasó, código 0 y salida vacía. |
| Enlaces reales de fabricantes | ⏭️ No se ejecutó. Las pruebas no salen a internet a propósito. |

## ⏳ P6 — Vínculo con NetDoctor

| # | Requisito | Estado |
|---|-----------|--------|
| 30 | Comandos aplicables por modelo y firmware | ⏳ |
| 31 | Advertencias conocidas por modelo | ⏳ |

---

## Dependencias

| Depende de | Estado | Para qué |
|---|---|---|
| 05 Dispositivos | ✅ | Cruce con inventario (P3) |
| 18 Alertas | ✅ | Alerta de EOL (P3) |
| 28 NetDoctor | 🟡 | [Catálogo guiado disponible](28-MODULO-NETDOCTOR.md). Falta el vínculo por modelo en P6. |

---

## ⚠️ Regla de copyright — verificar en cada fase

**Los datasheets de fabricantes NO se alojan en la plataforma.** Son propiedad de Cisco, Huawei, MikroTik y demás.

Política obligatoria:
1. Enlazar a la URL oficial del fabricante
2. Respaldo al Wayback Machine si la URL cae (los enlaces de Cisco y Huawei se rompen a menudo)
3. Resumen ejecutivo **propio** con cita de la fuente

Misma política que [[19-MODULO-DOCUMENTOS]]: la plataforma aloja punteros, no archivos de terceros.

### Verificación local de 29-P3 · 16 de diciembre de 2026

Se reutiliza el cruce de texto. Siguen abiertos 17 y 18 para la vinculación persistente. El sistema valida el formato del enlace registrado. La autenticidad de la fuente requiere revisión humana. No se contactan fabricantes ni equipos.

El informe usa `GET /catalog/devices/renewal?client_id=…`. Si la sede y la integración atribuyen el equipo a clientes distintos, queda fuera de ambos informes. Los avisos de renovación y la garantía de un dispositivo se presentan por separado.

**✅ Pasó** la selección de pruebas con datos ficticios y SQLite temporal. Desde `PY-MK/backend` se ejecutó `PYTHONPATH=. pytest -q tests/test_device_renewal.py tests/test_critical_device_alerts.py tests/test_device_warranty.py tests/test_catalog_device_detail.py tests/test_catalog_devices.py tests/test_catalog_role_access.py tests/test_alert_refresh.py tests/test_alerts_websocket.py tests/test_modulos_por_persona.py`.

```text
============================= test session starts =============================
================= 110 passed, 4 warnings in 197.61s (0:03:17) =================
TEST_EXIT=0 SQLITE_TEMP_REMOVED=True
```

**✅ Pasaron** las pruebas de componentes con `node --test --test-concurrency=2 tests/device-renewal.mjs tests/device-warranty.mjs tests/inicio-gestion.mjs tests/avisos-ordenes.mjs tests/resumen-alertas.mjs`, ESLint sobre los archivos modificados y TypeScript sin emitir archivos.

```text
ℹ tests 36
ℹ suites 0
ℹ pass 36
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 12850.4315
NODE_EXIT=0
ESLINT_EXIT=0
TSC_EXIT=0
```

**✅ Pasó** la comprobación en Chromium con respuestas simuladas en memoria.

```text
[360,360,[".modal",336,336],[".modal-body",312,312],[".report",304,304],["table",304,304]]
{"exportRows":6,"scripts":0,"images":0,"sources":3,"title":"Informe de renovación"}
```

**⏭️ No se ejecutó** el recorrido completo contra un servidor real durante esta prueba local. El CI del PR se consulta por separado.
