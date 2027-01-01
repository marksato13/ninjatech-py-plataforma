# Implementación — Portal Cliente

> Basado en: `DOCUMENTOS/14-PORTAL-CLIENTE.md`  
> Fecha: Mayo 2026

---

## Checklist de implementación

### Sidebar de navegación

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 1 | Inicio (`/portal`) | ✅ | `portal-sidebar.tsx` → `clientNavItems` |
| 2 | Inventario (`/portal/inventory`) | ✅ | `portal-sidebar.tsx` → `clientNavItems` |
| 3 | Documentos (`/portal/documents`) | ✅ | `portal-sidebar.tsx` → `clientNavItems` |
| 4 | Tickets (`/portal/tickets`) | ✅ | `portal-sidebar.tsx` → `clientNavItems` |
| 5 | Servicios (`/portal/services`) | ✅ | `portal-sidebar.tsx` → `clientNavItems` (nuevo) |
| 6 | Perfil (`/portal/profile`) | ✅ | `portal-sidebar.tsx` → `clientNavItems` |

### Dashboard del portal (`/portal`)

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 7 | Saludo personalizado con nombre y cargo | ✅ | `portal-shell.tsx` |
| 8 | KPI: Tickets abiertos | ✅ | `portal-shell.tsx` → `getSupportTickets({ ticket_status: "open" })` |
| 9 | KPI: Dispositivos activos | ✅ | `portal-shell.tsx` → `getDevices({})` + filtro `status === "active"` |
| 10 | KPI: Documentos disponibles | ✅ | `portal-shell.tsx` → `getProjectDocs()` |
| 11 | KPI: Estado seguridad | ✅ | `portal-shell.tsx` → derivado de tickets abiertos |
| 12 | Accesos rápidos a secciones del portal | ✅ | `portal-shell.tsx` → links a inventory, documents, tickets, services |

### Inventario (`/portal/inventory`)

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 13 | Lista de dispositivos del cliente | ✅ | `portal/inventory/page.tsx` → `getDevices({})` |
| 14 | Filtro por tipo de dispositivo | ✅ | `portal/inventory/page.tsx` → pills clickables + select |
| 15 | Semáforo de estado (activo/pendiente/retirado) | ✅ | `portal/inventory/page.tsx` → `STATUS_COLOR` map |
| 16 | Banner de alerta si hay dispositivos `pending_review` | ✅ | `portal/inventory/page.tsx` → banner naranja con conteo |
| 17 | KPIs: total, activos, pendientes, retirados | ✅ | `portal/inventory/page.tsx` → `kpis` + metric cards |

### Documentos (`/portal/documents`)

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 18 | Biblioteca de documentos compartidos | ✅ | `portal/documents/page.tsx` |
| 19 | Filtro por proyecto y tipo de documento | ✅ | `portal/documents/page.tsx` → selects |
| 20 | Badge de estado (Activo / Borrador / Archivado) | ✅ | `portal/documents/page.tsx` → `STATUS_BADGE` map |
| 21 | Preview de PDF dentro del portal | ✅ | `portal/documents/page.tsx` → iframe en modal |
| 22 | Abrir/descargar documento | ✅ | `portal/documents/page.tsx` → link externo + iframe |

### Tickets (`/portal/tickets`)

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 23 | Ver tickets abiertos y cerrados | ✅ | `portal/tickets/page.tsx` → tabs open/closed |
| 24 | Crear nuevo ticket (título, descripción, prioridad) | ✅ | `portal/tickets/page.tsx` → modal + `createSupportTicket()` |
| 25 | Ver historial de eventos de cada ticket | ✅ | `portal/tickets/page.tsx` → modal detalle con eventos |
| 26 | NO puede cambiar estado ni reasignar | ✅ | `portal/tickets/page.tsx` → sin botones de cambio de estado |
| 27 | Backend: CLIENT puede crear tickets | ✅ | `support_tickets/routers/router.py` → `RoleCode.CLIENT` + auto-resolve `client_id` |

### Servicios (`/portal/services`)

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 28 | Ver catálogo de servicios disponibles | ✅ | `portal/services/page.tsx` → `getServices()` |
| 29 | Solicitar un servicio con mensaje | ✅ | `portal/services/page.tsx` → modal + `createServiceRequest()` |
| 30 | Ver solicitudes propias | ⚠️ | Pendiente: `GET /services/requests` solo permite admin — ver `14-P-01` |

### Perfil (`/portal/profile`)

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 31 | Ver datos personales | ✅ | `portal/profile/page.tsx` |
| 32 | Barra de progreso de completitud del perfil | ✅ | `portal/profile/page.tsx` → `ProfileCompleteness` componente |
| 33 | Editar nombre y cargo | ✅ | `portal/profile/page.tsx` → modal editar + `updateMyProfile()` |
| 34 | Cambiar contraseña | ✅ | `POST /auth/change-password` (verifica `current_password` con `verify_password`, hashea nueva con `hash_password`, audita `user.password_changed`) + modal en `portal/profile/page.tsx` con 3 inputs (actual, nueva ≥8, confirmar) |
| 35 | Registrar skills y certificaciones | ✅ | `portal/profile/page.tsx` → modales de skill y certificación |

---

## Archivos modificados

| Archivo | Cambio |
|---------|--------|
| `frontend/src/components/dashboard/portal-sidebar.tsx` | Reemplazado nav de cliente con `clientNavItems` (6 items exactos del spec) + icono `Package` para Servicios |
| `frontend/src/components/dashboard/portal-shell.tsx` | KPIs actualizados a: Tickets abiertos, Dispositivos activos, Documentos disponibles, Estado seguridad; quick access → inventory/documents/tickets/services. **Nuevo:** KPI "Servicios contratados" usa `getClientServices(myClientId)` (real, no catalog count); filtra por `ends_at` futuro |
| `frontend/src/app/(portal)/portal/tickets/page.tsx` | Agregado botón "Nuevo ticket" + modal con form (título, descripción, prioridad) + `createSupportTicket()` |
| `frontend/src/app/(portal)/portal/services/page.tsx` | Creado (nuevo) — catálogo de servicios + modal solicitar servicio |
| `frontend/src/app/(portal)/portal/profile/page.tsx` | Agregado modal editar datos personales + `updateMyProfile()`. **Nuevo:** botón "Cambiar contraseña" + modal con 3 inputs y validación de longitud + match |
| `frontend/src/lib/api/auth-api.ts` | Agregado `updateMyProfile()` → `PATCH /auth/profile`. **Nuevo:** `changeMyPassword({current_password, new_password})` → `POST /auth/change-password` |
| `backend/app/modules/auth/routers/router.py` | Agregado `PATCH /auth/profile`. **Nuevo:** `POST /auth/change-password` con verificación de contraseña actual via `verify_password`, hashea nueva con `hash_password`, audita `user.password_changed`. Schema `PasswordChange` con `min_length=8` en new_password |
| `backend/app/modules/support_tickets/schemas/support_ticket.py` | `client_id: int \| None = None` en `SupportTicketCreate` (permite omitir para clientes) |
| `backend/app/modules/support_tickets/routers/router.py` | `POST /` ahora incluye `RoleCode.CLIENT`; auto-resolve `client_id` desde `ClientProfile` cuando es cliente |

---

## Archivos de referencia (sin cambios)

| Archivo | Rol |
|---------|-----|
| `frontend/src/app/(portal)/portal/inventory/page.tsx` | Inventario ya completo — filtros, KPIs, banner pending_review |
| `frontend/src/app/(portal)/portal/documents/page.tsx` | Documentos ya completo — filtros, preview PDF, badge estado |
| `backend/app/modules/services/routers/router.py` | `GET /services/` (público), `POST /services/requests` (público) |
| `backend/app/modules/support_tickets/services/ticket_service.py` | `list()` ya filtra por `client_id` del perfil cuando rol = CLIENT |

---

## Pendientes

| # | Pendiente | Razón |
|---|-----------|-------|
| ~~14-P-01~~ | ~~Ver solicitudes propias de servicios~~ | ✅ **Implementado** en sesión anterior |
| ~~14-P-02~~ | ~~Cambiar contraseña desde el portal~~ | ✅ **Implementado**: nuevo endpoint `POST /auth/change-password` con verificación + audit. UI con modal de 3 inputs y validación. Verificado vía API: con contraseña incorrecta devuelve 400 "Contraseña actual incorrecta"; con la correcta devuelve 200 y permite login con la nueva |
| ~~14-P-03~~ | ~~"Servicios contratados" como KPI real~~ | ✅ **Implementado**: `portal-shell.tsx` ahora hace `getClients()` (que para CLIENT devuelve sólo su empresa) + `getClientServices(id)`, y cuenta los que tienen `ends_at` futuro o `null`. El label del quick link también pasó de "Catálogo de servicios" a "Servicios contratados" |
| ~~14-P-04~~ | ~~Restricción de documentos por cliente~~ | ✅ **Implementado** (auditado): el endpoint `GET /project-docs` ya filtra por `Project.client_id == profile.client_id` cuando `current_user.role == CLIENT`, además exige `Project enabled` y `visibility=CLIENT` |
| ~~14-P-05~~ | ~~Entregables por revisar en el inicio~~ | ✅ El inicio muestra solo entregables activos y visibles para el cliente sin decisión, con enlace a Documentos. Conserva tickets, distingue errores de cada fuente de un estado vacío y no promete avisos automáticos. |
| ~~14-P-06~~ | ~~Conservar documentos ante fallos auxiliares~~ | ✅ Integrado en #334 (`39b4f62`). Regresión en `PY-MK/frontend/tests/portal-documentos.mjs`. Fallos de proyectos o tipos conservan el listado y sus acciones, con aviso y solo filtros disponibles. Un fallo del listado o del usuario sigue mostrando error de carga. Con ambos catálogos la gestión existente conserva su funcionamiento. Ver evidencia debajo. |

### 14-P-06 · Pruebas de documentos en Windows (2027-01-01)

El cargador de `tests/portal-documentos.mjs` compara las rutas relativas con prefijos escritos con `/`. En Windows, `path.relative` devuelve separadores `\`. Los componentes reales quedaban fuera de la lista y los 20 casos fallaban. El cargador normaliza los separadores antes de comparar, igual que `tests/soporte/pantalla.mjs`.

| Comprobación en Windows con Node 24.22.1 | Resultado |
|---|---|
| Antes del cambio | ❌ `TypeError: Cannot read properties of null (reading 'length')` en los 20 casos. |
| `node --test --test-isolation=none tests/portal-documentos.mjs` | ✅ `ℹ pass 20`, `ℹ fail 0`. |
| ESLint sobre el archivo con `--max-warnings=0` | ✅ Código 0, sin salida. |

El entorno local bloqueó los procesos secundarios del ejecutor de Node (`spawn EPERM`). Al ejecutar el mismo comando de prueba por separado para cada uno de los 98 archivos, pasaron 818 casos sin omisiones.

### 14-P-06 · Refresco de documentos (2026-12-07)

Un fallo de red, HTTP 408, 429 o 5xx permite consultar la última lista cargada y reintentar. Una denegación en el listado, el usuario o los catálogos oculta los documentos y la vista previa. El dossier se deshabilita mientras alguna consulta tenga error.

| Puerta | Resultado local |
|---|---|
| Regresiones del portal | ✅ Pasó. Salida completa de `node --test --test-reporter=spec tests/portal-documentos.mjs` debajo. |
| TypeScript | ✅ Pasó. `tsc --noEmit --incremental false`, código 0 y salida vacía tras completar `npm ci`. El primer intento, mientras npm instalaba Next, falló con `error TS7016: Could not find a declaration file for module 'next'.` |
| ESLint de la página y el arnés | ✅ Pasó. `eslint 'src/app/(portal)/portal/documents/page.tsx' tests/portal-documentos.mjs --max-warnings 0`, código 0 y salida vacía. |
| Gitleaks sobre el código y las pruebas en staging | ✅ Pasó. Salida literal debajo. |
| Build, lint global, npm audit, Semgrep y Trivy | ⏭️ No se ejecutaron localmente. La revisión local solicitó TypeScript, lint de archivos tocados y la suite del portal. |
| Backend y navegador | ⏭️ No se ejecutaron. El cambio se verificó con renderizado aislado, consultas y estado simulados. |

```text
3:42PM INF 0 commits scanned.
3:42PM INF scanned ~6966 bytes (6.97 KB) in 1.64s
3:42PM INF no leaks found
```

```text
✔ Conserva documentos con fallo de getProjects (331.7736ms)
✔ Conserva documentos con fallo de getDocTypes (124.211ms)
✔ Conserva documentos con fallo de getProjects y getDocTypes (99.8262ms)
✔ El fallo principal getMe no se presenta como vacío (85.3746ms)
✔ El fallo principal getProjectDocs no se presenta como vacío (60.8068ms)
✔ Gestión habilitada con catálogos completos (64.3759ms)
✔ Gestión bloqueada sin catálogo para colaborador (67.325ms)
✔ Conserva la lista tras fallo de red y permite reintentar (87.6629ms)
✔ Conserva la lista tras fallo de 503 y permite reintentar (55.5657ms)
✔ Oculta lista, descarga y vista previa abierta tras 401 (77.3893ms)
✔ Oculta lista, descarga y vista previa abierta tras 403 (43.8066ms)
✔ Oculta lista, descarga y vista previa abierta tras sesión expirada (75.4166ms)
✔ Oculta lista, descarga y vista previa abierta tras catálogo denegado (77.4043ms)
✔ Oculta lista, descarga y vista previa abierta tras 404 (54.3522ms)
ℹ tests 14
ℹ suites 0
ℹ pass 14
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 2428.7123
```

### Verificación de 14-P-06 (2026-12-05)

Recuperado el diff pausado en la rama `fix/portal-documentos-carga-parcial`,
base `80c203d` de `develop`. Se conserva la implementación recuperada y se añaden
pruebas en `PY-MK/frontend/tests/portal-documentos.mjs`.

| Puerta | Estado y evidencia |
|---|---|
| Regresión de consultas y renderizado | ✅ Pasó: `node --test tests/portal-documentos.mjs`, código 0; salida debajo |
| TypeScript | ✅ Pasó: `npx tsc --noEmit`, código 0, salida vacía |
| ESLint completo | ✅ Pasó: `npx eslint . --max-warnings 0`, código 0, salida vacía |
| Build | ✅ Pasó: `NEXT_PUBLIC_API_URL=/api/v1 npm run build`, código 0; extracto literal debajo |
| Audit | ✅ Pasó: `npm audit --audit-level=critical`, código 0; `1 low severity vulnerability` en minimatch, sin cambios de dependencias |
| Diff | ✅ Pasó: `git diff --check`, código 0, salida vacía |
| Gitleaks | ✅ Pasó: `gitleaks protect --staged --no-banner --redact`, código 0: `INF no leaks found` |
| Backend pytest | ⏭️ No se ejecutó: cambio exclusivo de frontend y documentación |
| npm ci | ⏭️ No se ejecutó: se reutilizaron dependencias instaladas del checkout recuperado; lockfile sin cambios |
| Semgrep y Trivy | ⏭️ No se ejecutaron localmente: ejecutables no disponibles; pendientes de CI |
| Navegador e integración real | ⏭️ No se ejecutó: validación aislada con API y hooks de consulta simulados; no acredita interacción, descargas reales ni permisos de servidor |

Salida de regresión (tiempos omitidos):

```text
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

Extracto literal del build:

```text
✓ Compiled successfully in 11.9s
  Finished TypeScript in 10.0s ...
✓ Generating static pages using 13 workers (65/65) in 2.7s
```

La primera ejecución de lint con el test en formato CJS falló con
`A configuration object specifies rule "react-hooks/set-state-in-effect", but could not find plugin "react-hooks".`
Se cambió únicamente el arnés de pruebas a ESM y se volvió a ejecutar el lint completo con éxito.
Aprendizaje: los clones independientes de `%TEMP%` no aparecen en `git worktree list`;
hay que contrastar ambos inventarios al recuperar un diff pausado.

### Verificación de 14-P-05

La carga de Documentos se reutiliza en `portal-shell.tsx`. El inicio enlaza a la biblioteca, donde el cliente registra sus decisiones. El proyecto y la fecha se muestran cuando están disponibles.

| Puerta | Resultado y evidencia |
|---|---|
| Playwright con la compilación y Chromium a 390 px | ✅ Pasó, código 0. `{"viewport":"390px","visibleTickets":1,"visibleDocuments":2,"documentCount":7,"excludedDocuments":5,"mixedSources":true,"singleRequestPerSource":true,"noMutation":true,"documentsLink":true,"metadataOnlyIfAvailable":true,"noOverflow":true,"documentsFailureKeepsTickets":true,"ticketsFailureKeepsDocuments":true,"accurateEmptyState":true}` |
| Compilación del frontend con `NEXT_PUBLIC_API_URL=/api/v1 npm run build` | ✅ Pasó. `✓ Compiled successfully in 31.7s`, `Finished TypeScript in 36.7s` y `✓ Generating static pages using 13 workers (65/65) in 2.2s`. |
| ESLint de `portal-shell.tsx` con `--max-warnings 0` | ✅ Pasó, código 0 y salida vacía. |
| Gitleaks sobre el contenido en staging | ✅ Pasó. `INF no leaks found`. |
| Navegador conectado al backend | ⏭️ No se ejecutó. Los casos se probaron con respuestas ficticias de la API. |
