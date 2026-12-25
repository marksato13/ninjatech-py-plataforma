# Implementación — Módulo Configuración

> [Plan de Configuración](../PLANIFICACION/20-MODULO-CONFIGURACION.md) · Documentado el 2026-08-05 · Revisado en `5ec0a0f` el 2026-12-14 (33-P-12).

**Queda uno de doce pendientes.** Falta decidir el tratamiento de los catálogos globales (20-P-10). La pestaña de umbrales usa la API existente.

---

## Checklist de implementación

### Catálogos

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 1 | Modelo `Area` con slug y `organization_id` nullable | ✅ | `db/models/area.py` |
| 2 | Modelo `ProjectType` con slug | ✅ | `db/models/project_type.py` |
| 3 | Modelo `Product` ligado a área | ✅ | `db/models/product.py` |
| 4 | `is_active` en los tres catálogos (retiro lógico) | ✅ | los tres modelos |
| 5 | Unicidad de `name` y `slug` compuesta con `organization_id` | ✅ | `db/models/area.py` · `project_type.py` · `product.py` → `UniqueConstraint` + migración `20260806_01` |

### Endpoints

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 6 | `GET /areas` | ✅ | `modules/catalogs/routers/router.py:64` |
| 7 | `GET /project-types` | ✅ | `router.py:76` |
| 8 | `GET /products` filtrado por organización | ✅ | `modules/catalogs/routers/router.py:88` |
| 8b | `POST` / `PUT /areas` | ✅ | `router.py` → `create_area` · `update_area` |
| 8c | `POST` / `PUT /project-types` | ✅ | `router.py` → `create_project_type` · `update_project_type` |
| 8d | `GET /areas/{id}/usage` y `/project-types/{id}/usage` | ✅ | `router.py` → `_contar_uso()` |
| 9 | `POST` / `PUT /doc-types` | ✅ | `modules/docs/routers/router.py:116` / `:141` |
| 9a | Gestión de productos, cambio de estado y consulta de uso | ✅ | [`GET /products/manage`, `PUT /products/{id}` y `GET /products/{id}/usage`](../../PY-MK/backend/app/modules/catalogs/routers/router.py#L309), #294 |
| 9b | Consultar y guardar umbrales | ✅ | [`GET/PUT /alerts/thresholds`](../../PY-MK/backend/app/modules/alerts/routers/router.py#L86), 18-P-02 |

### Frontend

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 10 | Navegación por cuatro pestañas | ✅ | [Tipos de proyecto, Áreas, Productos y Tipos de documento](../../PY-MK/frontend/src/app/%28admin%29/dashboard/settings/page.tsx#L206) |
| 11 | Listado de tipos de proyecto | ✅ | `settings/page.tsx` |
| 12 | Listado de áreas | ✅ | `settings/page.tsx` |
| 13 | Listado + alta de tipos de documento | ✅ | `settings/page.tsx` |
| 14 | Validación Zod en el formulario | ✅ | `docTypeSchema` (name ≥2, scope enum) |
| 15 | Gating por rol (`isSuperAdmin` / `isAdmin`) | ✅ | `settings/page.tsx` → `getStoredUser()` |
| 16 | Pantalla para editar umbrales de alertas | ✅ | [Formulario de Configuración](../../PY-MK/frontend/src/app/(admin)/dashboard/settings/alert-threshold-settings.tsx) y [pruebas](../../PY-MK/frontend/tests/alert-thresholds.mjs). |
| 17 | CRUD de áreas desde Configuración | ✅ | `settings/page.tsx` → pestaña **Áreas** + `POST/PUT /areas` |
| 18 | CRUD de tipos de proyecto desde Configuración | ✅ | `settings/page.tsx` → pestaña **Tipos de proyecto** + `POST/PUT /project-types` |
| 19 | Desactivación con aviso de uso | ✅ | `settings/page.tsx` + `GET /areas/{id}/usage` y `/project-types/{id}/usage` |

---

## Pendientes y cierres

| # | Pendiente | Prioridad | Detalle |
|---|-----------|-----------|---------|
| ~~20-P-01~~ | ~~**CRUD de áreas desde la UI**~~ | — | ✅ **Resuelto 2026-08-09**: la pantalla `/dashboard/settings`, pestaña **Áreas**, permite crear, editar y desactivar áreas usando `POST /areas`, `PUT /areas/{id}` y `GET /areas/{id}/usage`. Antes de desactivar un área usada muestra el conteo de dependencias y envía `confirm_deactivation: true` solo tras confirmación del administrador |
| ~~20-P-02~~ | ~~**CRUD de tipos de proyecto desde la UI**~~ | — | ✅ **Resuelto 2026-08-09**: la pantalla `/dashboard/settings`, pestaña **Tipos de proyecto**, permite crear, editar y desactivar tipos usando `POST /project-types`, `PUT /project-types/{id}` y `GET /project-types/{id}/usage`. Mantiene los catálogos globales como visibles/no editables |
| ~~20-P-03~~ | ~~Alta y edición de productos~~ | — | ✅ 2026-12-14 · Configuración → Productos admite alta, edición y desactivación reversible. El nombre genera un identificador estable. Se permite retirar área o resumen de forma explícita. Se valida el área activa y visible, se rechazan duplicados y se exige confirmar la desactivación si hay proyectos vinculados. Ver evidencia al final. |
| ~~20-P-04~~ | ~~Cambiar `is_active` de productos desde la UI~~ | — | ✅ **Implementado 2026-12-02** en Configuración → Productos. El listado administrativo incluye inactivos, el modal muestra cuántos proyectos usan el producto y el servidor exige confirmación si hay uso. El cambio registra auditoría y conserva las referencias. Ver evidencia en [Activación de productos](#activación-de-productos--2026-12-02) |
| ~~20-P-05~~ | Pestaña de umbrales operativos | Completado | [#412](https://github.com/marksato13/ninjasec-platform/pull/412) completa la lectura, validación, edición y reintento sobre la API de `be74ecd`. Evidencia al final. |
| ~~20-P-06~~ | ~~Endpoints `POST`/`PUT` para areas y project-types~~ | — | ✅ **Resuelto 2026-08-06**: `catalogs/routers/router.py`. Slug derivado del nombre, unicidad validada con 409, catálogos globales protegidos. Tests en `tests/test_catalogs_write.py` (12) |
| ~~20-P-07~~ | ~~Aviso de uso antes de desactivar~~ | — | ✅ **Reforzado 2026-08-08**: `GET /areas/{id}/usage` y `/project-types/{id}/usage` devuelven el uso. El `PUT` rechaza con `409` y `detail.in_use_by` la desactivación de un catálogo usado salvo que reciba `confirm_deactivation: true`; la baja sigue siendo lógica y conserva las referencias históricas. Tests en `tests/test_catalogs_write.py` |
| ~~20-P-08~~ | ~~**`GET /products` no filtra por organización**~~ | — | ✅ **Resuelto 2026-08-06**: filtro por `organization_id` en los tres catálogos. `Area`/`ProjectType` además admiten globales (`NULL`). Tests en `tests/test_catalogs_tenant_isolation.py` (5) — **verificado que fallan sin el fix** |
| ~~20-P-09~~ | ~~**`unique` global en catálogos multi-tenant**~~ | — | ✅ **Resuelto 2026-08-06**: `UniqueConstraint(organization_id, name/slug)` en `Area`, `ProjectType` y `Product` + migración `20260806_01_catalog_tenant_unique.py`. Tests en `tests/test_catalogs_composite_unique.py` (5) |
| 20-P-10 | `organization_id` nullable en `Area` y `ProjectType` | 🟡 Media | Los catálogos globales son visibles y de solo lectura. Falta decidir si se mantienen o se exige una organización para cada registro. |
| ~~20-P-11~~ | ~~Los catálogos los lee el rol `client`~~ | — | ✅ **Resuelto 2026-08-09**: investigado antes de asumir -- el frontend de `/portal` nunca llama a `getAreas()`/`getProjectTypes()`/`getProducts()` (solo `(admin)/dashboard`). Decisión: el rol `client` no necesita leerlos. `GET /areas`, `/project-types` y `/products` pasaron de `Depends(get_current_user)` (cualquier rol autenticado) a `require_roles(super_admin, admin, collaborator)`. Verificado en `tests/test_catalog_role_access.py`: client → 403 en los tres, admin/collaborator siguen en 200. |
| ~~20-P-12~~ | ~~Contenidos: borrador, vista previa y aprobación de la web pública~~ | — | La dirección está en [ADR 01](../ARQUITECTURA/ENTORNOS-Y-LIMITES.md). Criterios en el [plan del módulo](../PLANIFICACION/20-MODULO-CONFIGURACION.md#contenidos--20-p-12). ✅ Hechos el inventario, la sección Contenidos y la publicación con aprobación de los servicios. Edita el administrador y aprueba el superadministrador. Ver evidencia al final. |

---

## ✅ Riesgo de aislamiento cerrado — 2026-08-06

`20-P-08` era el pendiente más grave de los módulos 15-22 y no estaba detectado en la primera pasada.

**Lo que había:** `list_products()` ejecutaba `select(Product).where(Product.is_active == True)` sin cláusula de organización, mientras sus vecinos —`collection`, `organizations`, `devices`— sí filtraban. Era una omisión puntual, no un criterio de diseño.

**Cerrado.** Los tres catálogos filtran ahora por `organization_id`, con una distinción deliberada:

| Modelo | `organization_id` | Regla aplicada |
|---|---|---|
| `Product` | `NOT NULL` | Solo la organización propia |
| `Area` · `ProjectType` | nullable | Propia **+** globales (`NULL`), que son los del seed |

**Verificado de verdad:** los tests se ejecutaron contra el código original y **fallaron los 3 de aislamiento**. Un test que pasa antes y después del fix no prueba nada.

`20-P-09` era el complemento: sin unicidad compuesta, el segundo tenant no podía dar de alta sus propios catálogos. Resuelto con `UniqueConstraint(organization_id, name/slug)` y la migración `20260806_01`.

> ⚠️ **Un límite que queda escrito:** en PostgreSQL los `NULL` son distintos entre sí, así que la restricción compuesta no impide dos catálogos globales con el mismo nombre. Los globales vienen del seed, que sí es controlado. Si algún día se permite crearlos por API, hace falta un índice parcial.

---

## Antecedentes de la gestión de catálogos

Era el módulo **menos completo** de los construidos: funcionaba como *visor*, no como panel. Tras la sesión del 2026-08-06 ya tiene escritura real de `areas` y `project_types`, con:

- Slug derivado del nombre (`Auditoría Técnica` → `auditoria-tecnica`), sin pedirle al administrador que sepa qué es un slug
- Duplicados rechazados con **409**, no con un `IntegrityError` crudo
- Catálogos globales protegidos: se ven, no se editan
- Registros de otra organización devuelven **404**, no 403 — no se confirma que existan
- No se borra, se desactiva: un área referenciada por proyectos históricos no puede desaparecer

El orden inicial incluía ~~20-P-04~~ y ~~20-P-11~~. Sus cierres se conservan en la tabla de pendientes. El estado de los productos se gestiona desde #294 y la revisión de lectura quedó documentada el 2026-08-09.

---

## Activación de productos — 2026-12-02

- `GET /products/manage`, `GET /products/{id}/usage` y `PUT /products/{id}` requieren `admin` o `super_admin` y se limitan a la organización de la sesión. Uso y escritura devuelven 404 para productos ajenos.
- `GET /products` alimenta los selectores con productos activos. La pestaña Productos usa el listado de gestión para mostrar el estado de cada producto y permitir la reactivación.
- La actualización y el evento `products.updated` se guardan en la misma transacción. El evento incluye el estado final y el número de proyectos de la organización que usaban el producto al desactivarlo.
- `PY-MK/backend/tests/test_products_activation.py` cubre confirmación, referencias históricas, auditoría, reactivación, 404 entre organizaciones y 403 para colaboradores.

| Verificación local | Estado | Salida |
|---|---|---|
| `tsc --noEmit` | ✅ Pasó | Código 0, sin salida |
| `eslint --max-warnings 0` sobre los tres archivos TS/TSX modificados | ✅ Pasó | Código 0, sin salida |
| `pytest -q tests/test_products_activation.py tests/test_catalogs_write.py tests/test_catalog_role_access.py tests/test_catalogs_tenant_isolation.py` | ❌ Falló | `ImportError while loading conftest` al importar `modules/projects/routers/repositories.py:165`. `AssertionError: Status code 204 must not have a response body`. Código 4, sin recolección de casos |
| `python -m compileall -q app/modules/catalogs tests/test_products_activation.py` | ✅ Pasó | Código 0, sin salida |
| `gitleaks protect --staged --no-banner --redact` | ⏭️ No se ejecutó | `git add` no pudo crear `index.lock` (`Permission denied`) |
| `gitleaks stdin --no-banner --redact` sobre el diff y el archivo nuevo | ✅ Pasó | `INF no leaks found` |
| Build y auditoría npm | ⏭️ No se ejecutaron | La verificación frontend local se acotó a TypeScript y ESLint con las dependencias enlazadas |
| Semgrep y Trivy | ⏭️ No se ejecutaron | Ejecutables fuera de PATH |

---

## ✅ CRUD de catálogos en Configuración — 2026-08-09

`20-P-01` y `20-P-02` quedan cerrados: los endpoints de escritura que existían desde la Tanda 0 ya están conectados desde `/dashboard/settings`.

**Pantalla creada:**

| Pestaña | Acciones | Endpoints |
|---|---|---|
| **Áreas** | Listar, crear, editar y desactivar | `GET /areas`, `POST /areas`, `PUT /areas/{id}`, `GET /areas/{id}/usage` |
| **Tipos de proyecto** | Listar, crear, editar y desactivar | `GET /project-types`, `POST /project-types`, `PUT /project-types/{id}`, `GET /project-types/{id}/usage` |

La UI mantiene el patrón de Configuración: pestañas dentro de `/dashboard/settings`, formularios compactos, validación en el cliente, acciones restringidas a `admin` y `super_admin`, y uso de las alertas existentes en lugar de `alert()` o `window.confirm`.

**Flujo de desactivación con uso:**

1. El administrador pulsa desactivar sobre un área o tipo de proyecto.
2. La pantalla consulta el endpoint `/usage` correspondiente.
3. Si `in_use_by` es mayor que cero, se muestra el conteo antes de continuar.
4. Al confirmar, la UI envía `PUT` con `is_active: false` y `confirm_deactivation: true`.
5. El backend rechaza con `409` cualquier desactivación usada que no incluya confirmación; con confirmación conserva las referencias históricas y solo cambia `is_active`.

**Evidencia de pruebas:**

```bash
docker run --rm -v /home/m4rk/workspace/worktrees/issue-9-backend/PY-MK/backend:/app -w /app python:3.12-slim sh -c 'pip install -q -r requirements.txt && PYTHONPATH=. pytest -q tests/test_catalogs_write.py'
```

**Resultado:** `14 passed, 52 warnings`.

---

## API de umbrales operativos por organización · 2026-08-09

~~Se consideró cerrado 20-P-05 por la implementación del backend.~~ La referencia original era `a1ac5e8`. En el historial de esta rama, `be74ecd` incorporó la API, el motor de [18-P-02](18-MODULO-ALERTAS.md) y las [pruebas de umbrales](../../PY-MK/backend/tests/test_alert_thresholds.py). La pantalla se completó después en el módulo 20.

**Cambios verificables:**

- Nueva tabla `organization_alert_thresholds` con clave primaria `organization_id`, `overdue_days` y `no_review_days`
- Modelo `db/models/organization_alert_threshold.py` relacionado con `Organization`
- Servicio `modules/alerts/services/threshold_service.py` con fallback explícito a `7` días para tickets vencidos y `30` días para dispositivos sin revisión
- Endpoints `GET /alerts/thresholds` y `PUT /alerts/thresholds`, restringidos a `super_admin` y `admin`
- Auditoría `alerts.thresholds.update` al guardar cambios

**Comportamiento por organización:**

| Caso | Resultado |
|---|---|
| Organización sin configuración propia | Usa defaults `overdue_days = 7` y `no_review_days = 30` |
| Organización con configuración propia | El motor de alertas lee los valores persistidos sin reiniciar el servicio |
| Otra organización tiene umbrales distintos | No se leen ni se mezclan; cada tenant consulta por su `organization_id` |
| Colaborador intenta leer o cambiar umbrales | Respuesta 403 |

**Prueba ejecutada:**

```bash
docker run --rm -v /home/m4rk/workspace/worktrees/issue-8-backend/PY-MK/backend:/app -w /app python:3.12-slim sh -c 'pip install -q -r requirements.txt && PYTHONPATH=. pytest -q tests/test_alert_thresholds.py'
```

**Resultado:** `6 passed, 28 warnings`.

## 20-P-05 · Umbrales en Configuración · 2026-12-14

El cierre de agosto cubría la API. Esta entrega recupera la pantalla de configuración en `/dashboard/settings` para administración. El formulario lee y guarda dos enteros de 1 a 3650 días. Los tickets se evalúan al consultar alertas. Los equipos se evalúan cuando se actualizan los estados. El botón Guardar no solicita esa actualización.

- `PY-MK/frontend/src/app/(admin)/dashboard/settings/alert-threshold-settings.tsx` implementa carga, cambios, validación, descarte y reintento.
- `PY-MK/frontend/tests/alert-thresholds.mjs` comprueba la integración de la pestaña y el contrato con datos sintéticos.

✅ Pruebas locales de API y frontend en esta rama

```text
pytest -q tests/test_alert_thresholds.py
6 passed, 2 warnings in 3.39s
npm test
ℹ tests 110
ℹ suites 0
ℹ pass 110
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 5169.2138
TSC_EXIT=0
LINT_ALL_EXIT=0
✓ Compiled successfully in 25.2s
  Finished TypeScript in 39.8s ...
✓ Generating static pages using 13 workers (65/65) in 1841ms
```

✅ Chrome local con perfiles simulados. El segundo perfil también reintentó la lectura tras un error.

```text
super_admin 1440 carga, límites, descartar, error 503, guardar y recargar OK
admin 390 carga, límites, descartar, error 503, guardar y recargar OK
collaborator sin formulario OK
```

❌ Primeros intentos de entorno. Node devolvió `Error: spawn EPERM` y la primera simulación móvil omitió el mapa de permisos, con `TypeError: Cannot convert undefined or null to object`. Se repitió la suite con permisos de ejecución y la navegación con permisos ficticios completos.

⏭️ Sin pruebas sobre organizaciones reales ni despliegue. La persistencia del backend se probó en una base desechable. El navegador recibió respuestas simuladas.

## 20-P-03 · Alta y edición de productos · 2026-12-14

Configuración → Productos admite alta, edición y desactivación reversible. El nombre genera un identificador estable. Se permite retirar área o resumen de forma explícita. Se valida el área activa y visible, se rechazan duplicados y se exige confirmar la desactivación si hay proyectos vinculados.

El administrador o superadministrador crea productos con `POST /products`. El servidor determina la organización y el identificador. `PATCH /products/{id}` admite cambios parciales. `PUT /products/{id}` conserva el contrato de activación anterior. Omitir un campo lo conserva y enviar `null` en el área o resumen retira ese dato. El colaborador consulta productos activos. Los proyectos históricos conservan el vínculo cuando se archiva un producto.

### Evidencia de la rama

- ❌ Primera comprobación. La primera corrida de interfaz falló en cinco casos con `ReferenceError [Error]: React is not defined`. Se agregó React al montaje aislado y pasaron los seis casos de Productos y la suite completa.
- ✅ Backend con organizaciones ficticias y SQLite temporal. Archivos de prueba en `PY-MK/backend/tests` (`test_product_catalog.py`, `test_catalogs_write.py`, `test_catalogs_tenant_isolation.py`, `test_catalog_role_access.py`, `test_catalogs_end_to_end.py`, `test_catalogs_composite_unique.py`).
- ✅ Frontend con `node --test --test-concurrency=2 "tests/*.mjs"`, `tsc --noEmit --incremental false` y `eslint . --max-warnings 0`.

```text
31 passed, 2 warnings in 13.25s
ℹ tests 271
ℹ suites 0
ℹ pass 271
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 28371.8881
TSC_EXIT=0
ESLINT_EXIT=0
```

✅ Navegador aislado con componentes reales, transporte simulado y red bloqueada.

```text
Edge 159.0.4402.55
catalogo-1440 sin desborde: True
admin 1440: nombre invalido bloqueado, duplicado conserva formulario, alta y refresco OK
admin 1440: PUT parcial sin slug, area y resumen retirados con null OK
admin 1440: 3 dependencias, cancelar sin PUT, confirmar, desactivar y reactivar OK
catalogo-390 sin desborde: True
editar-390 sin desborde: True
super_admin 390: reintento, area retirada conservada, renombre sin cambiar el estado OK
admin con menu bloqueado y collaborator: sin formulario ni llamadas a /products OK
Solicitudes de red interceptadas: 0 Errores del navegador: []
```

⏭️ Sin ejecución local de la compilación completa, los escáneres del repositorio y el recorrido de extremo a extremo contra un servidor real. Esas puertas corren en el CI del PR. El entorno de producción queda en pausa.

### Revisión cruzada del PR #431 · 2026-12-14

El [control de OpenAPI](https://github.com/marksato13/ninjasec-platform/actions/runs/49416628229/job/152105773287) detectó `request-body-additional-properties-narrowed` en el PUT de estado. Se conservó íntegramente su esquema y se separó la edición de datos en PATCH. Un área retirada durante la edición queda marcada y se conserva el borrador tras un error de lectura.

El alta y las ediciones invalidan la lista de proyectos y los selectores. Las ocho pruebas de Productos cubren el cambio de área durante la edición, la recuperación tras un fallo de consulta y la confirmación al desactivar. En la verificación aislada de Chromium, un error de recarga conservó los campos.

```text
Chromium aislado · edición de datos con PATCH y estado con PUT
{"areasStatus":"success","area":"9","selected":"Área elegida","name":"Producto editado","summary":"Resumen sin guardar","calls":[],"alerts":[],"errors":[]}
ℹ tests 8
ℹ pass 8
ℹ fail 0
ℹ skipped 0
```

✅ Verificación posterior a los cambios

```text
31 passed, 2 warnings in 7.33s
ℹ tests 284
ℹ suites 0
ℹ pass 284
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 21892.7713
TSC_EXIT=0
ESLINT_EXIT=0
```

## 20-P-12 · Contenidos, pasos 1 y 2 · 2026-12-24

`/dashboard/contenidos` reúne lo que se publica en la web, la página donde aparece, quién lo cambia y el enlace a su editor. Entran administración y superadministración. No añade API, tablas ni formularios.

El [inventario](../../PY-MK/frontend/src/lib/contenidos-publicos.ts) separa dos grupos.

| Origen | Contenido | Quién lo cambia |
|---|---|---|
| Panel | Servicios que se pueden solicitar | Administrador y superadministrador |
| Panel | Servicios destacados y menú del sitio | Superadministrador |
| Código | Portada, áreas, proyectos, casos, Nosotros, Contacto, Colabora, textos legales, redes y datos para buscadores | Pull request y nueva versión |

**Lo que encontró el inventario y condiciona el paso 3**

- Un servicio creado no se puede corregir. La API permite crearlo, asignarle área y eliminarlo, pero no editar su texto ni retirarlo de la web.
- Los destacados se publican al guardarlos, sin borrador ni aprobación.
- Los servicios que describe la web y los del catálogo son dos listas independientes.

El primer punto se resolvió en el paso 3. Los destacados solo los cambia quien aprueba, así que siguen publicándose al guardar.

### Verificación local

| Puerta | Resultado |
|---|---|
| Pruebas nuevas y barra lateral | ✅ `tests 29`, `pass 29`, `fail 0`. Una de ellas exige que cada página pública figure en el inventario. |
| Suite de interfaz | ✅ `tests 441`, `pass 441`, `fail 0`, `skipped 0`. |
| TypeScript y ESLint de los archivos cambiados | ✅ Código 0 en ambos. |
| Compilación | ✅ `✓ Compiled successfully in 13.7s`, `✓ Generating static pages using 13 workers (73/73)`. |
| Menús, accesos y destacados del servidor | ✅ `114 passed, 8 warnings in 52.97s`. La primera pasada falló en `test_todo_menu_tiene_modulo_o_queda_libre_a_proposito`; la pantalla quedó registrada como libre porque no tiene API propia. |
| Navegador con respuestas simuladas | ✅ Superadministrador y administrador a 1440 y 390 px, en claro y oscuro. Sin desborde ni errores de página. Los tres editores se abrieron con teclado y el administrador solo recibió el de Servicios. |
| Suite completa del servidor | ⏭️ No se ejecutó en local. Corre en el CI del PR. |

## 20-P-12 · Contenidos, paso 3 · 2026-12-24

Un cambio en un servicio pasa por borrador y aprobación antes de llegar a la web. Se edita desde Comercial → Servicios → **Editar**.

| Paso | Quién | Qué ocurre |
|---|---|---|
| Guardar borrador | Administrador o superadministrador | Solo se ve en el panel. La vista previa usa la tarjeta del portal del cliente. |
| Enviar a aprobar | Administrador o superadministrador | Aparece como «Por aprobar» en el catálogo. Si se vuelve a editar, regresa a borrador. |
| Publicar o devolver | Superadministrador | Publicar sustituye lo visible y guarda lo anterior. Devolver exige un motivo. |
| Recuperar una versión | Administrador o superadministrador | Copia la versión a un borrador nuevo, que sigue la misma aprobación. |

**Cómo se protege**

- Las versiones viven en `service_revisions`. La web, el portal y la portada leen `services`, que solo cambia al publicar. Un borrador no puede salir aunque una consulta olvide filtrarlo.
- Un servicio que un administrador crea como público nace interno, con esa versión enviada a aprobar. Antes se publicaba al crearlo.
- Cada acción lleva la versión que la persona tenía delante. Si otra la cambió, la respuesta es 409 y lo escrito se conserva en pantalla.
- Cada paso queda en auditoría con su número de versión. Otra organización y un administrador de otra línea reciben 404.
- La primera publicación guarda también el contenido previo al historial, para poder volver a él.

El slug y el área no se editan aquí, porque hay enlaces y solicitudes que dependen de ellos.

**Migración.** `20261224_01` crea la tabla `service_revisions`. No modifica datos existentes. Revertirla elimina borradores e historial, pero conserva lo publicado.

### Verificación local del paso 3

| Puerta | Resultado |
|---|---|
| Flujo, permisos, línea y otra organización | ✅ 11 pruebas nuevas en `test_servicios_borrador_aprobacion.py`. |
| Suite completa del servidor | 🟡 `1 failed, 1965 passed, 1 skipped`. Falló `test_el_contrato_exportado_incluye_las_rutas_de_la_capsula`: abre otro proceso, que en ese equipo cargó una versión distinta de FastAPI. El mismo exportador con las versiones del proyecto terminó con código 0. |
| Suite de interfaz | ✅ `pass 448`, `fail 0`. Incluye 7 pruebas del editor. |
| TypeScript, ESLint de los archivos cambiados y compilación | ✅ Código 0. |
| Migración | 🟡 Un solo `head` y SQL de PostgreSQL generado y revisado. No se aplicó en local; la ejecuta el CI. |
| Navegador contra un servidor local con datos inventados | ✅ Editar, enviar, publicar, recuperar, conflicto y alta por administrador. Escritorio oscuro y 390 px claro, sin desborde. |
