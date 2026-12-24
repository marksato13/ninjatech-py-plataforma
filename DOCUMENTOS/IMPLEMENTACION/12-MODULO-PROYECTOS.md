# Implementación — Módulo Proyectos

> Basado en: `DOCUMENTOS/12-MODULO-PROYECTOS.md`  
> Fecha: Mayo 2026

---

## Checklist de implementación

### Vista Cards

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 1 | Cards con nombre y cliente asociado | ✅ | `projects/page.tsx` |
| 2 | Badge de estado | ✅ | `projects/page.tsx` → `getStatusBadgeClass()` |
| 3 | Borde izquierdo con color de estado | ✅ | `projects/page.tsx` → `STATUS_COLOR` map (corregido) |
| 4 | Fechas clave (inicio / fin) en las cards | ✅ | `projects/page.tsx` → `item.start_date` / `item.end_date` (agregado) |
| 5 | Tags: tipo, área, servicio | ✅ | `projects/page.tsx` → `card-tags` |
| 6 | Barra de progreso por estado | ✅ | `projects/page.tsx` → `statusProgress()` |

### Filtros

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 7 | Filtro por los cuatro estados de `ProjectStatus` | ✅ | `projects/page.tsx` y `backend/app/db/models/enums.py` coinciden tras #183 (`96388e0`). |
| 8 | Filtro por tipo de proyecto | ✅ | `projects/page.tsx` → dinámico desde `projectTypes` |
| 9 | Filtro por cliente | ✅ | `projects/page.tsx` |
| 10 | Filtro por área | ✅ | `projects/page.tsx` |

### Acciones por rol

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 11 | Ver todos los proyectos: admin/super_admin | ✅ | `projects/page.tsx` |
| 12 | Crear proyecto: admin/super_admin | ✅ | `projects/page.tsx` → `{isAdmin && <button>}` + `<ProjectForm />` |
| 13 | Eliminar proyecto: **solo super_admin** | ✅ | `projects/page.tsx` → `{isSuperAdmin && <button>}` (corregido) |
| 14 | Ver detalle del proyecto | ✅ | Link a `/dashboard/projects/${id}` |

### Estados de proyecto (mapa de colores corregido)

| # | Estado | Color UI |
|---|--------|---------|
| 15 | `planning` → Planificación | `var(--primary)` |
| 16 | `active` → Activo | `var(--success)` |
| 17 | `paused` → En pausa | `var(--warning)` |
| 18 | `completed` → Completado | `var(--muted)` |
| 19 | ~~`cancelled` → Cancelado~~ | Se retiró en #183. El estado anterior `on_hold` también salió del selector. |

---

## Archivos modificados

| Archivo | Cambio |
|---------|--------|
| `backend/app/db/models/project.py` | Nueva columna `budget_label: String(80) \| None` |
| `backend/app/modules/projects/schemas/project.py` | `ProjectRead/Create/Update` con `budget_label` |
| `backend/app/modules/projects/routers/extras.py` | `GET /project-members` ahora acepta `project_id` opcional; sin filtro devuelve todos los miembros de la org actual (join con `Project` para validar org boundary) |
| `frontend/src/lib/api/projects.ts` | `ProjectItem` con `budget_label`; payloads `createProject`/`updateProject` aceptan `budget_label`. Nueva función `getAllProjectMembers()` |
| `frontend/src/app/(admin)/dashboard/projects/page.tsx` | `isSuperAdmin` constante; `QK.projects()` en queryKey y setQueryData; delete guard `isSuperAdmin`; `STATUS_COLOR` map; `statusProgress` con `on_hold`; filtros con 5 estados correctos; borderLeft + fechas en cards. **Nuevo:** toggle `Lista` ↔ `Kanban` (5 columnas por estado). **Nuevo:** carga `getAllProjectMembers()` y muestra avatares overlapping de hasta 4 miembros por card + conteo. **Nuevo:** chip `💰 budget_label` junto a fechas. **Nuevo:** select inline para cambiar estado por card (visible para `isAdmin`) que llama `updateProject` y notifica |

---

## Archivos de referencia (sin cambios)

| Archivo | Rol |
|---------|-----|
| `frontend/src/lib/api/projects.ts` | `ProjectItem` con `start_date`, `end_date`; `getProjects()`, `createProject()`, `updateProject()`, `deleteProject()` |
| `frontend/src/components/forms/project-form.tsx` | Formulario de creación de proyecto |
| `frontend/src/app/(admin)/dashboard/projects/[id]/page.tsx` | Página de detalle del proyecto |

---

## Pendientes

| # | Pendiente | Razón |
|---|-----------|-------|
| ~~12-P-01~~ | ~~Collaborator ve todos los proyectos~~ | ✅ **Implementado** en sesión anterior |
| ~~12-P-02~~ | ~~Actualizar estado inline desde el listado~~ | ✅ **Implementado**: select de estado en cada card (visible para `isAdmin`) que llama `updateProject({status})` y muestra toast. Disponible en lista y kanban |
| ~~12-P-03~~ | ~~Presupuesto en las cards~~ | ✅ **Implementado**: columna DB `budget_label`, schemas, chip 💰 en las cards. 6 proyectos seedeados con presupuestos demo |
| ~~12-P-04~~ | ~~Vista agrupada por estado (Kanban)~~ | ✅ **Implementado**: toggle Lista/Kanban en el header del panel. Vista Kanban con 5 columnas (planning/active/on_hold/completed/cancelled) cada una con header coloreado, contador y fondo translúcido del color del estado. Las cards de proyecto se renderizan iguales en ambos modos |
| ~~12-P-05~~ | ~~Equipo asignado visible en cards~~ | ✅ **Implementado**: `getAllProjectMembers()` (backend ahora acepta query sin filtro), map agrupado por `project_id`. Cards muestran hasta 4 avatares circulares overlapping (color generado por `user_id * 47 % 360`) + iniciales + total de miembros |
| ~~12-P-06~~ | ~~Migración Alembic para `budget_label`~~ | ✅ **Resuelto** (verificado 2026-08-06): `20260522_01_pending_schema_updates.py:43-44` |
| ~~12-P-07~~ | ~~Plantillas y creación guiada~~ | ✅ **Implementado** (issue #86, 2026-08-10): `lib/project-templates.ts` — catálogo simple versionado en código (4 plantillas: Auditoría ISO 27001, Implementación SIEM/Wazuh, Revisión de seguridad perimetral, Diagnóstico de red inicial), no hay editor de plantillas desde la UI en esta fase. `project-form.tsx` gana un selector de plantilla (o "en blanco") que precarga nombre/descripción; el resto del formulario (cliente, tipo, servicio) lo sigue eligiendo el usuario porque esos catálogos son por organización. Al crear el proyecto, el checklist de la plantilla se materializa como `ProjectTask` reales (endpoint `POST /project-tasks/` ya existente, sin cambios de backend) asignadas al usuario que crea el proyecto — reasignables después desde el detalle del proyecto como cualquier tarea. De paso, se tradujeron las etiquetas de `statusOptions` de este formulario (estaban hardcodeadas en inglés: "Planning"/"Active"/"Paused"/"Completed"). **Nota histórica del issue #91.** El selector ofrecía `on_hold` y `cancelled`. #183 (`96388e0`) lo alineó con `ProjectStatus`. |
| ~~12-P-08~~ | ~~Editar todos los campos del proyecto desde el panel~~ | ✅ **Implementado** (2026-12-01): nombre, tipo, área, servicio, producto, presupuesto, fechas, estado y descripción; vaciar un campo opcional lo borra; `project.updated` en auditoría. El cliente se asigna aparte y no se cambia. La línea se cambia en Configuración → Líneas y accesos |
| ~~12-P-09~~ | ~~Relación explícita entre proyectos~~ | ✅ **Implementado** (2026-12-01): tabla `project_links` (migración `20261210_01`), `/projects/{id}/links`, seis tipos que se leen en los dos sentidos, solo admins y dentro de sus líneas. Pruebas: `tests/test_editar_y_relacionar_proyectos.py` |
| ~~12-P-10~~ | ~~Estado y aprobación de requisitos en el Centro de mando~~ ([#317](https://github.com/marksato13/ninjasec-platform/issues/317)) | Resumen interno en producción. El control optativo por etapa se integró en [#321](https://github.com/marksato13/ninjasec-platform/pull/321) y se publicó mediante [#323](https://github.com/marksato13/ninjasec-platform/pull/323), fusionado a main en 1bc0674. La designación del representante del piloto queda pendiente de confirmación con el cliente. |
| ~~12-P-11~~ | ~~Equipos reutilizables y confirmación atómica~~ | ✅ #337 (`77ce94d`) integró la selección de personas y la confirmación en una sola transacción. Ver las verificaciones de PostgreSQL y de la interfaz más abajo. |
| ~~12-P-12~~ | ~~Casos editoriales destacados~~ | ✅ #357 (`a59f2a1`) y #366 (`1b2aacf`). La lista `approvedHighlights` sigue vacía hasta recibir autorizaciones documentadas. |
| ~~12-P-14~~ | ~~Buzón por proyecto y conversión a tarea~~ | ✅ #376 (`6d43830`) y #404 (`9885154`). El hilo confirma la tarea al recuperar la lectura. La integración con Telegram sigue fuera de esta entrega. |
| ~~12-P-15~~ | ~~Alianzas por proyecto~~ | ✅ #379 (`e1244d0`), #380 (`45f080b`) y #407 (`1a4444c`). Incluye contratos, entregas, liquidaciones y reparto. Se conservan las ampliaciones previstas en la planificación. |
| ~~12-P-16~~ | ~~Subtareas de GitHub en Mis tareas~~ | ✅ #384 (`c631b21`) y #406 (`145e850`). Jerarquía por repositorio. Los pendientes derivados se detallan en la segunda tabla de este módulo. |

### 12-P-05 y 12-P-21 · Equipo asignado en proyectos privados · 2026-12-16

- [x] Mantener disponible la tarjeta y distinguir una carga pendiente, una consulta fallida y un equipo vacío. La lista, la vista rápida y la ficha ocultan los datos de una consulta fallida y permiten reintentar. Quien solo recibe el resumen ve el nombre y la descripción compartida.
- [x] Usar la autorización de gestión del proyecto para las acciones de equipo. Ambos formularios comprueban que la persona siga disponible antes de enviar. Tras una asignación, se actualizan los miembros del proyecto y la lista de equipos.
- [x] Probar Leyenda 7 con un responsable, fechas pendientes, parciales y completas y un miembro sin nombre. Se usaron cuentas y datos ficticios.

✅ Pruebas de presentación desde `PY-MK/frontend` con Node 24.22.1. ESLint se ejecutó con `--max-warnings 0` en los seis archivos del frontend y TypeScript en el proyecto completo. Extracto de la salida.

```text
node --test tests/project-team-state.mjs tests/project-center-links.mjs
✔ Leyenda 7 conserva la tarjeta durante la carga y el error, sin inventar un equipo vacío (375.3073ms)
✔ las fechas no cambian de día, el usuario sin nombre sigue asignado y el resumen no abre el detalle (128.5143ms)
✔ la asignación espera ambas consultas y descarta miembros, usuarios inactivos y clientes (67.6944ms)
✔ sin gestión no se usa la caché y al asignar solo se invalidan el listado y el equipo afectado (6.9282ms)
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 4904.2854
TEST_EXIT=0
LINT_EXIT=0
TS=0
DIFF_EXIT=0
```

✅ Chromium con Playwright en `127.0.0.1`. Se montaron los componentes reales de lista, tarjeta, diálogos y ficha con respuestas simuladas. Se comprobó el reintento desde la vista rápida, un fallo al cargar personas tras elegir una, la asignación y la recuperación de la ficha tras perder la lectura del equipo.

```text
390px | lista y ficha recuperadas | miembros=1->2 | altas=1 | solicitudes externas=0 | errores JS=0 | desborde lista=0px
1440px | lista y ficha recuperadas | miembros=1->2 | altas=1 | solicitudes externas=0 | errores JS=0 | desborde lista=0px
BROWSER_EXIT=0
```

⏭️ No se ejecutaron el build completo ni las pruebas de integración con el backend. La validación local se limitó al frontend aislado y no usó el sitio desplegado.

### Evidencia de 12-P-10

El resumen usa el GET de requisitos del proyecto y su clave de caché existente. Distingue la versión más reciente de una aprobación histórica y abre la pestaña Requisitos. La previsualización y el portal del cliente excluyen el resumen. Las etapas conservan sus reglas de avance.

| Comprobación | Estado | Evidencia |
|---|---|---|
| `git diff --check` | ✅ Pasó | Sin salida, código 0. |
| `tsc --noEmit -p .` | ✅ Pasó | Sin salida, código 0. |
| ESLint en los tres archivos TSX | ✅ Pasó | Sin salida del linter, código 0. |
| `NEXT_PUBLIC_API_URL=/api/v1 npm run build` | ✅ Pasó | `Compiled successfully in 17.9s` y `Generating static pages using 13 workers (65/65) in 2.2s`. |
| Playwright con datos ficticios | ✅ Pasó | `PASÓ: Estado de requisitos … Última versión v2 … ESPERANDO RESPUESTA … Aprobación anterior · v1`; `PASÓ: vista previa oculta Estado de requisitos (0 tarjetas)`; `PASÓ: /dashboard/projects/317?tab=requirements … Requisitos aria-pressed=true`; `PASÓ: Aún no hay versiones de requisitos.`; `PASÓ: HTTP 503 simulado → No pudimos cargar el estado de requisitos. … 0 peticiones de mutación`. |
| Suite de backend local | ⏭️ No se ejecutó | El cambio solo afecta el frontend y su documentación. La suite queda a cargo del CI del PR. |

### Aprobación por representante y etapa

La configuración está en Requisitos del equipo y solo la administran los perfiles autorizados. El portal permite decidir sobre la versión enviada a la cuenta designada. La auditoría conserva el actor, la fecha y la versión de la decisión. El servidor comprueba el avance del Plan y del seguimiento manual. La migración `20261221_01` añade tres columnas anulables y una referencia a la cuenta del representante.

| Comprobación | Estado | Evidencia |
|---|---|---|
| Backend con Python 3.12 y SQLite de pruebas | ✅ Pasó | `54 passed, 10 warnings in 16.66s`. Incluye representante, lectores, avance manual, Plan, nueva versión e hito de GitHub al 100 %. |
| TypeScript y ESLint focalizado | ✅ Pasó | Ambos terminaron con código 0 y sin diagnósticos. |
| Compilación de frontend | ✅ Pasó | `Compiled successfully in 19.4s` y `Generating static pages using 13 workers (65/65) in 2.3s`. |
| Playwright con API y perfiles ficticios | ✅ Pasó | `PASÓ representante`, `PASÓ lector`, `PASÓ admin`, `PASÓ plan`. |
| Alembic | ✅ Pasó sin conexión | `20261221_01 (head)`. El SQL genera tres `ADD COLUMN` y la clave foránea `ON DELETE SET NULL`. |
| PostgreSQL local | ⏭️ No se ejecutó | Motor Docker local inaccesible. El CI ejecuta la migración sobre un PostgreSQL desechable. |

#### Regresión de la interfaz de requisitos · 2026-12-16

✅ Pasó `node --test tests/project-requirements.mjs` desde `PY-MK/frontend`. Las [seis pruebas](../../PY-MK/frontend/tests/project-requirements.mjs) renderizan los componentes del Centro, el seguimiento, Requisitos y el Plan con datos ficticios en la caché de TanStack Query. Con la v2 enviada, la aprobación de v1 se muestra como histórica. Los casos distinguen la carga, una respuesta vacía y un error de lectura. También cubren las acciones de cada perfil, la configuración por etapa y las opciones del Plan con y sin el bloqueo comunicado por la API.

```text
ℹ tests 6
ℹ suites 0
ℹ pass 6
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 4722.5193
TEST_EXIT=0
```

✅ ESLint revisó el archivo nuevo con la versión instalada de React. Las dependencias locales se reutilizaron en modo lectura tras comprobar que `package-lock.json` y `eslint.config.mjs` coincidían con los de la rama.

```text
REACT=19.3.1 ESLINT_ERRORS=0 ESLINT_WARNINGS=0
ESLINT_EXIT=0
```

✅ Playwright en Chromium aislado comprobó que la vista previa oculta el resumen y que este reaparece al volver al Centro. Con el cliente de API del frontend y un transporte simulado, el lector no vio acciones de decisión. Al cancelar una aprobación no se emitió ninguna petición. Aprobar y pedir cambios enviaron la decisión sobre el identificador de v2. También se comprobó la solicitud de actualización del Plan y del seguimiento.

```text
CHROMIUM=159.0.8154.6
MOBILE=390x844 CENTER=OK PREVIEW=OK RETURN=OK
UPDATED=['acceptance-coverage', 'project-plan', 'tracking'] ERRORS=[]
READER=OK CANCEL=OK APPROVE_V2=OK REQUEST_CHANGES_V2=OK INVALIDATIONS=OK
EXTERNAL_REQUESTS=0 ERRORS=0
```

⏭️ No se ejecutaron el build ni la integración con el servidor. Esta ampliación solo añade pruebas de interfaz. No verifica la auditoría ni el bloqueo efectivo en el servidor tras cambiar de representante. La designación para el piloto sigue pendiente de confirmación con el cliente.

### Evidencia de 12-P-11

La confirmación agrupa el alta de todas las personas seleccionadas, su recibo y la auditoría en una sola transacción. Los equipos y proyectos ajenos se ocultan con HTTP 404. El alta requiere la misma autorización por línea y persona que la asignación individual.

| Puerta | Estado | Evidencia |
|---|---|---|
| Migración en PostgreSQL local | Pasó | `20261221_02 (head)`; `Running upgrade 20261221_01 -> 20261221_02, Catálogo de equipos y comprobantes de confirmación.` |
| Concurrencia en PostgreSQL | Pasó | `EQUIPOS_POSTGRES_OK \| 3 carreras comprobadas con pg_blocking_pids`; alta de equipo contra equipo, asignación individual y conversión de ticket. |
| Atomicidad e idempotencia | Pasó | `HTTP 500 \| Fallo controlado de auditoría`; se verificaron cero altas tras revertir. `HTTP 200 \| Lote completo tras rollback`, `HTTP 200 \| Reintento idempotente`, `HTTP 409 \| Duplicados históricos impiden el lote`. `TEST_EXIT=0`. |
| Aislamiento de organización, rol y línea | Pasó | `HTTP 404 \| Confirmación rechaza proyecto ajeno`, `HTTP 404 \| Confirmación rechaza equipo ajeno`, `HTTP 404 \| Confirmación rechaza persona ajena`, `HTTP 403 \| Carnalito no confirma equipos`, `HTTP 404 \| Admin limitado no asigna persona de otra línea`, `HTTP 200 \| Admin limitado asigna persona visible`. |
| Regresión de Proyectos y Tickets | Pasó | `35 passed, 2 warnings in 9.78s`. |
| TypeScript, ESLint y compilación local | Pasó | Código `0`; `Compiled successfully in 44s`; `Generating static pages ... (65/65)`. |
| Playwright móvil local, API simulada | Pasó | `PASÓ selección explícita, estados y reintento con mismo UUID`; `PASÓ conflicto 409 exige otra vista y reselección`; `PASÓ catálogo actualizado y viewport móvil sin desbordamiento`; `PASÓ permiso false oculta flujo nuevo y conserva alta individual`. |
| Producción | No se ejecutó | La verificación usó únicamente un PostgreSQL local desechable. |

La comprobación reproducible vive en `PY-MK/backend/scripts/verify_project_teams_postgres.py`. Ejecutarla desde el directorio del backend con `PYTHONPATH=.`, `APP_ENV=testing` y un PostgreSQL desechable vacío en `127.0.0.1:55433`, con la base `verify_12p11` y el usuario local `pilot`. El script verifica el destino y aplica Alembic antes de crear datos sintéticos.

## 12-P-12 · Casos editoriales destacados

Integrado en #357. La portada usa exclusivamente la lista de slugs autorizados en `PY-MK/frontend/src/lib/editorial-highlights.ts`. Reutiliza `proyectosVisibles()` y proyecta slug, título, resumen y etiqueta de evidencia. La lista real queda vacía hasta contar con decisiones documentadas. El catálogo público y sus anclas siguen disponibles en /proyectos. La referencia de aprobación queda en el servidor. No se consulta la API de proyectos internos.

| Comprobación | Estado | Evidencia |
|---|---|---|
| Contrato por slug con datos sintéticos | Pasó | `node --test tests/editorial-highlights.mjs`: `tests 2`, `pass 2`, `fail 0`. Node emitió `MODULE_TYPELESS_PACKAGE_JSON`. |
| ESLint focalizado | Pasó | `ESLINT_EXIT=0`. El primer intento durante npm ci falló con `Cannot find module 'next/dist/compiled/babel-packages'`. |
| Producción y CI remoto | No se ejecutó | Solo se verificó el worktree local antes de abrir el borrador. |
| Build y HTML local | Pasó: BUILD_EXIT=0, 65/65 páginas. SMOKE_OK: portada sin bloque editorial; detalle público conserva ancla. El primer npm run build no encontró next mientras se instalaban dependencias; se ejecutó el binario local de Next. |

### Verificación del desplazamiento a las fichas · 2026-12-09

Con la selección vacía, Playwright pulsó enlaces sintéticos desde la portada al catálogo local compilado. En Chromium, el borde inferior de la cabecera quedó a 73 px. Distancia medida en píxeles CSS desde ese borde hasta el inicio de cada destino:

| Destino | Escritorio (1440 × 900) | Pixel 7 emulado (412 × 839) |
|---|---:|---:|
| `#plataforma-ninjasec` | 14.765625 | 15.109375 |
| `#lab-alta-disponibilidad` | 15.0625 | 15.28125 |
| `#aws` (en preparación) | 14.65625 | 15.015625 |
| `#desarrollo` (sección) | 15.390625 | 14.9375 |
| `#plataforma-ninjasec` con el margen desactivado | -73.234375 | -72.890625 |

### Cambiar la selección editorial

En un PR de frontend, editar `approvedHighlights` en `PY-MK/frontend/src/lib/editorial-highlights.ts`. Para agregar un destacado, usar como `slug` el `id` exacto de una entrada elegible de `proyectosVisibles()` y registrar en `approvalRef` la referencia a su autorización documentada, sin copiar datos personales. El orden del arreglo determina el orden de portada. Para retirar un destacado, quitar su entrada. Los enlaces anteriores de portada y la presencia en el catálogo no acreditan autorización.

La UI solo muestra las tarjetas en la portada pública, con resumen, etiqueta de evidencia y enlace a `/proyectos#slug`. La selección vacía omite la sección. El cambio de selección se revisa en código; esta entrega no incluye editor de dashboard, carga de medios ni persistencia de backend.

## 12-P-14 · Buzón por proyecto

- [x] Hilo compartido y paginado en portal y centro de proyecto.
- [x] Conversión idempotente a tarea con bloqueo de fila en PostgreSQL y auditoría sin contenido del mensaje.
- [x] QA de API con dos clientes sintéticos en una organización. Cada cliente vio su hilo, el equipo respondió y dos conversiones devolvieron el mismo ID. Se verificaron 404 entre proyectos, colaboración sin membresía y 403 al convertir como cliente.
- [x] Migración 20261221_05 verificada con PostgreSQL desechable.

Evidencia: `31 passed, 2 warnings in 38.59s` para test_project_inbox y
test_seguimiento. PostgreSQL: `PASS PostgreSQL 16: upgrade 05, downgrade 04, upgrade 05.`

Frontend Design orientó el hilo cronológico con roles legibles, bloques
discretos y los tokens existentes. Emil orientó la confirmación en contexto
y la ausencia de movimiento en el envío. Web Design Guidelines orientó
etiquetas, objetivos de 44 px, foco visible y anuncios de resultado. Impeccable
no estaba visible en los directorios de skills consultados.

El turno anterior dejó creado el worktree, sin cambios de código. No quedó
una salida de cierre recuperada. En el relevo se observó `rg .../12*`
con error 123 por el comodín de ruta en Windows y una invocación prematura de
`tsc` antes de que terminara `npm ci`. Ambos se corrigieron al usar
`rg --glob` y esperar la instalación.

QA de frontend: TypeScript y ESLint focalizado con código 0. Build:
`Generating static pages using 13 workers (64/64)`. Chromium/Edge con
respuestas sintéticas del portal a 390 y 1440 px, claro y oscuro: 4 casos
pasaron con estado vacío, foco visible, envío por teclado, anuncio y sin
desborde del buzón. Las dos primeras sondas fallaron por fixtures incompletos
de sesión y evidencias; el caso aislado simuló los endpoints ajenos con 503.
Vercel React Best Practices guio la consulta paginada compartida y la
invalidación en paralelo al crear una tarea.

El lanzamiento oculto mediante Start-Process fue rechazado por política.
Next se ejecutó en primer plano en loopback para la prueba y se detuvo.
El navegador del equipo, el E2E navegador/API sin mocks y la conversión
concurrente en PostgreSQL no se ejecutaron en este corte.

Seguimiento antes de integrar: la concurrencia se verificó sobre d35d753 en
PostgreSQL 16.16. El segundo intento esperó el bloqueo y ambos obtuvieron
el mismo ID. Quedaron una tarea, un vínculo y una auditoría.
Edge con backend local y SQLite desechable verificó cliente A, cliente B y
equipo a 390 y 1440 px en claro y oscuro. Tras escribir, responder, convertir
y recargar, el reintento devolvió el mismo ID y el acceso cruzado devolvió
404. Salida: `1 passed, 1 warning in 34.29s`. Se reenviaron peticiones HTTP
al backend local; el WebSocket de alertas quedó fuera del alcance.

Revisión independiente de Tetsu, ctx_05d7df0c6a06: la hora UTC sin zona
se interpretaba como hora local. La API ahora serializa el instante con
UTC explícito. Regresión de API: `1 passed in 5.33s`. Comprobación de zona:
`PASS: 15:00 UTC equivale a 10:00 en Lima`.

El CI 48476499998 detectó dos inventarios exhaustivos sin project_messages.
Se registró la tabla bajo el filtro del proyecto y en la clasificación
de reinicio de datos, y se protegió el borrado normal de proyectos con
mensajes. Prueba local: `56 passed in 70.27s` en los inventarios y el buzón.
El caso HTTP específico de borrado con historial devolvió 409 y la prueba
focalizada terminó con `1 passed in 4.18s`. Sin ejecutar un reinicio de datos real.

### 12-P-14 · Confirmar la tarea al releer el mensaje · 2026-12-13

- [x] Si se pierde la respuesta al crear una tarea, la siguiente lectura del hilo del equipo puede confirmar el vínculo. Se actualizan seguimiento, Mis tareas y la lista del proyecto una sola vez por recuperación. El buzón evita repetir la escritura automáticamente, conserva un error independiente de envío y descarta los avisos al cambiar de proyecto o de vista. La recuperación depende de que el hilo siga abierto y devuelva el mensaje.

**Falló antes del ajuste** en la base `e28491a`. Reproducción con datos ficticios.

```text
HEAD | 15 s | Tarea #123 vinculada | No pudimos crear la tarea. Vuelve a intentarlo.
HEAD | 30 s | {'posts': [[9, 44]], 'gets': 3, 'invalidations': []} | red 0
```

**Pasó después del ajuste** en la copia aislada del frontend con las dependencias locales.
Se ejecutó `node --test "tests/*.mjs"`, ESLint sobre los dos archivos con
`--max-warnings 0` y `tsc --noEmit`. La prueba de navegador usa React Query
y datos simulados a 390 px con reloj acelerado.

```text
✔ un cambio rechazado conserva las consultas y permite reintentar (163.0669ms)
ℹ tests 75
ℹ suites 0
ℹ pass 75
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 5627.4411
SUITE_EXIT=0
ESLINT_EXIT=0
TSC_EXIT=0
Chromium 159.0.8154.6
Tras error de creación y de envío ['No pudimos enviar el mensaje. Vuelve a intentarlo.', 'No pudimos crear la tarea. Vuelve a intentarlo.']
15 s | Tarea #123 vinculada al mensaje. | No pudimos enviar el mensaje. Vuelve a intentarlo.
30 s | {'posts': [[9, 44]], 'gets': 3, 'invalidations': [['tracking', 9], ['portal-my-tasks'], ['portal-project-tasks', 9, 22]]}
Cambio de proyecto y vista de cliente | alertas 0 | invalidaciones adicionales 0 | red 0
PLAYWRIGHT_EXIT=0
```

**No se ejecutó** contra datos reales. La prueba local aísla el componente.
La integración completa se comprueba por separado en el CI del PR.

### 12-P-14 · Actualizar las listas al crear una tarea desde el buzón · 2026-12-13

- [x] Al crear una tarea desde un mensaje se marcan para actualizar «Mis tareas» y la lista del proyecto, junto con el buzón y el seguimiento. Al volver a esas vistas dentro del minuto de caché se consultan los datos actualizados.
- [x] Verificar con las claves reales de TanStack Query y una respuesta simulada que un reintento muestra una sola tarea, que otro proyecto y las tareas de GitHub conservan sus datos y que un error de creación deja intactas las consultas.

❌ Antes de la corrección, con la lista personal cargada, se devolvía el resultado anterior. Extracto de la prueba de regresión.

```text
AssertionError [ERR_ASSERTION]: ["portal-my-tasks"]
+ []
- [
-   {
-     id: 123
-   }
- ]
```

✅ Tras la corrección, desde `PY-MK/frontend`, con Node 24.22.1 y `node --test tests/project-inbox.mjs`.

```text
✔ tras convertir y reintentar, Mis tareas y el proyecto muestran la tarea una sola vez sin esperar un minuto (130.1432ms)
✔ una conversión fallida conserva las consultas previas (37.7145ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1076.4251
ESLINT_EXIT=0
TSC_EXIT=0
```

El lint se limitó a `src/components/tracking/project-inbox.tsx` y `tests/project-inbox.mjs` con `--max-warnings 0`. El tipado se verificó con `tsc --noEmit`.

⏭️ No se ejecutó el backend en esta prueba local de caché. El usuario y la respuesta HTTP son sintéticos. La prueba no crea datos ni verifica por sí sola la idempotencia del servidor.

### 12-P-14 · Conservar el vínculo y actualizar la sesión del cliente · 2026-12-13

- [x] Actualizar el mensaje del equipo con el identificador que devolvió el servidor. Mantener la paginación y las demás conversaciones incluso si falla la recarga del hilo. Un error al crear no modifica el vínculo.
- [x] Actualizar cada 15 segundos la lista o el tablero del proyecto mientras la pestaña está activa. Recuperar la lista con teclado sin recargar la página.

❌ Antes, la prueba con dos páginas encontraba el mensaje antiguo sin vínculo tras una creación exitosa.

```text
AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
+         task_id: null
-         task_id: 123
TEST_EXIT=1
```

✅ Pasó la comprobación con Chromium y dos contextos independientes a 390 px. Las respuestas fueron sintéticas y los intervalos reales.

```text
Chromium 159.0.8154.6
Equipo | POST → #123 | GET hilo → 503 | mensaje: Cliente / 12 dic. 2026, 10:03 a. m. /  / Entrega /  / Tarea #123 vinculada | botón habilitado: False
Cliente | seguimiento 0/1 | Lo próximo #123 | Tareas del proyecto / Lista / Tablero / Pendientes / 1 / Tarea #123 / Entrega / En curso / 0 /  / Sin tareas /  / Hechas / 0 /  / Sin tareas | GET seguimiento 2 | GET lista 2 | red 0
Cliente | seguimiento 1/1 | Lista y Tablero: una tarea #123 hecha | vínculo en el hilo de cliente: 0 | POST: 1 | red 0
Cliente | GET tareas 503 → Reintentar + Enter → Lista y Tablero #123 hecha | recargas 0 | red 0
```

✅ Pasaron por separado la suite del frontend con Node, ESLint de los archivos modificados, TypeScript y `pytest -q tests/test_project_inbox.py` con SQLite temporal. El primer montaje de la prueba de reintento iniciaba otra petición al renderizar (`TypeError [Error]: retry is not a function`). Se ajustó el montaje para reproducir el panel ya abierto.

```text
✔ la respuesta vincula solo el mensaje antiguo elegido antes de volver a consultar el hilo (100.4721ms)
✔ el portal vuelve a consultar las tareas activas y permite reintentar tras un error (78.6501ms)
ℹ tests 46
ℹ pass 46
ℹ fail 0
ℹ skipped 0
SUITE_EXIT=0
ESLINT_EXIT=0
TSC_EXIT=0
======================== 1 passed, 2 warnings in 6.53s ========================
PYTEST_EXIT=0
```

⏭️ No se probó en producción ni con clientes reales. Los duplicados del servidor se comprueban en la prueba de API separada.

## 12-P-15 · Alianzas por proyecto

### 12-P-15 · Confirmar el destino de cada registro · 2026-12-13

- [x] Los formularios conservan la elección por identificador. Si desaparece un destino, el formulario exige que se vuelva a elegir. Las entregas y liquidaciones conservan sus borradores cuando la lista queda vacía. Guardar una reinicia únicamente su formulario.

**Falló antes del ajuste** en la base `e28491a`. Reproducción con datos ficticios.

```text
390 px | #9 Mallas retirada → selecciones ['8', '8'] | envíos simulados [('deliveries', 8), ('settlements', 8)] | red 0
1440 px | vacía → formularios visibles [False, False] | al volver título='' importe='' selecciones=['', '']
```

**Pasó después del ajuste** en la copia aislada del frontend con las dependencias locales.
Se ejecutó `node --test "tests/*.mjs"`, ESLint sobre los dos archivos con
`--max-warnings 0` y `tsc --noEmit`. La prueba de navegador usa React Query
y datos simulados.

```text
✔ un cambio rechazado conserva las consultas y permite reintentar (103.0518ms)
ℹ tests 75
ℹ suites 0
ℹ pass 75
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 3242.5274
SUITE_EXIT=0
ESLINT_EXIT=0
TSC_EXIT=0
Chrome 158.0.8127.108
390 px | #9 retirada → selecciones ['', ''], desborde [0, 0]
390 px | reordenar conserva #9 | retirada y retorno sin asignar, 0 envíos | #8 explícita, fallo conserva borrador, reintento y liquidación USD 12550 céntimos, reinicios independientes
390 px | vacía, formularios visibles [True, True], botones bloqueados
390 px | al volver título='Informe de avance' importe='125,50' selecciones=['', ''] | red 0 | errores 0
390 px | destinos distintos [8,9] y [9,8] → solo se borra #9 y se mantienen los otros campos
1440 px | #9 retirada → selecciones ['', ''], desborde [0, 0]
1440 px | reordenar conserva #9 | retirada y retorno sin asignar, 0 envíos | #8 explícita, fallo conserva borrador, reintento y liquidación USD 12550 céntimos, reinicios independientes
1440 px | vacía, formularios visibles [True, True], botones bloqueados
1440 px | al volver título='Informe de avance' importe='125,50' selecciones=['', ''] | red 0 | errores 0
1440 px | destinos distintos [8,9] y [9,8] → solo se borra #9 y se mantienen los otros campos
1440 px | Asignar persona: retiro individual y doble sin envío ni reactivación, elección explícita {'partner_id': 2, 'user_id': 4} | red 0, errores 0
CHROME_EXIT=0
```

**No se ejecutó** contra datos reales. La prueba local aísla el componente.
La integración completa se comprueba por separado en el CI del PR.

### 12-P-15 · Comprobación del importe de liquidación · 2026-12-12

- [x] Validar en pantalla el mismo intervalo que acepta el servidor, de 1 a 1 000 000 000 céntimos. Aceptar coma o punto decimal, sin separadores de miles. Mantener el concepto, el aliado y la moneda cuando hay un error y devolver el foco al importe.
- [x] Añadir pruebas de conversión sin redondeo, importes extremos y formatos inválidos. Sin cambios de contrato, permisos ni operaciones sobre pagos reales.

✅ Pasó `node --test tests/settlement-amount.mjs` en el frontend. Node avisó de la detección del tipo de módulo TypeScript (`MODULE_TYPELESS_PACKAGE_JSON`).

```text
ℹ tests 5
ℹ suites 0
ℹ pass 5
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 290.2373
```

✅ Pasaron TypeScript sin emisión, ESLint sin advertencias y `git diff --check`. Código 0, sin errores.

⏭️ No se ejecutó ninguna transferencia ni se escribió en una base real. El cambio está limitado al formulario.

✅ Pasó Playwright con el formulario real, datos sintéticos y guardado simulado en Edge a 390 y 1440 px. Se comprobó la descripción del error, el foco y el envío único tras corregir con Enter.

```text
0 El importe mínimo es 0,01. foco y descripción correctos, 0 envíos
10000000.01 El importe máximo es 10 000 000,00. foco y descripción correctos, 0 envíos
0,01 => 1 PEN concepto conservado, 1 envío simulado, 0 solicitudes de red
10000000.00 => 1000000000 USD concepto conservado, 1 envío simulado, 0 solicitudes de red
12,29 => 1229 PEN concepto conservado, 1 envío simulado, 0 solicitudes de red
```

### 12-P-15 · Entregas y liquidaciones por asignación · 2026-12-13

- [x] El aliado y el equipo pueden distinguir entregas del mismo nombre y dos asignaciones de una empresa. El filtro y sus recuentos abarcan entregas y liquidaciones. Deja intactos los formularios y el cálculo del reparto.
- [x] El selector conserva la asignación al reordenar la lista y vuelve a todas las disponibles si desaparece la elegida. Una entrega compartida de un tercero no revela el nombre ni el número de su contrato. El cliente solo ve títulos compartidos.
- [x] Comprobar teclado, retirada de la asignación, nombres largos y error de actualización. La vista se limita a los datos que ya devuelve el servidor.

❌ Al invertir las asignaciones en los datos de ejemplo, la vista anterior no distinguía a qué contrato pertenecía cada entrega.

```text
partner · HTML idéntico al invertir 8 y 9 aun con títulos distintos: true
admin · HTML idéntico al invertir 8 y 9 aun con títulos distintos: true
ℹ tests 5
ℹ pass 2
ℹ fail 3
```

✅ Pasaron por separado las pruebas de backend `test_alliances.py`, `test_alliance_portal.py` y `test_alliance_profit.py` en SQLite temporal, las pruebas de Node, ESLint focalizado y TypeScript. Se probaron la interacción con React y la presentación en Chrome con Playwright, respuestas simuladas y temas claro y oscuro.

```text
======================= 7 passed, 2 warnings in 23.53s ========================
PYTEST_EXIT=0
✔ las entregas y liquidaciones identifican al aliado por asignación, sin atribuir la entrega ajena (181.4467ms)
✔ el filtro separa contratos de una empresa y mantiene la correspondencia entre entrega y liquidación (26.3958ms)
✔ una selección que ya no existe vuelve a todas las asignaciones disponibles (12.6485ms)
ℹ tests 49
ℹ pass 49
ℹ fail 0
ℹ skipped 0
SUITE_EXIT=0
ESLINT_EXIT=0
TSC_EXIT=0
Chrome 158.0.8127.108
390 px | aliado: teclado #8, reordenar, #12 sin filas, #9 retirada → todas, 503 sin filas | cliente: 2 títulos | admin: formulario intacto | desborde 0 px | red 0
1440 px | aliado: teclado #8, reordenar, #12 sin filas, #9 retirada → todas, 503 sin filas | cliente: 2 títulos | admin: formulario intacto | desborde 0 px | red 0
CHROME_EXIT=0
320 light aliado/cliente | nombres 120, textos 160 | desborde 0 | privacidad OK
320 dark aliado/cliente | nombres 120, textos 160 | desborde 0 | privacidad OK
390 light aliado/cliente | nombres 120, textos 160 | desborde 0 | privacidad OK
390 dark aliado/cliente | nombres 120, textos 160 | desborde 0 | privacidad OK
1440 light aliado/cliente | nombres 120, textos 160 | desborde 0 | privacidad OK
1440 dark aliado/cliente | nombres 120, textos 160 | desborde 0 | privacidad OK
Peticiones 0
CHROME_EXIT=0
```

⏭️ No se conectó el navegador a un cliente real ni se registraron liquidaciones reales. El cambio se limita a la presentación y filtrado.

### 12-P-15 · Revisión visual del filtro y los selectores · 2026-12-13

- [x] Preservar la flecha de selección de la interfaz en ambos temas. Reservar espacio para la flecha y alinear las filas con los encabezados del panel.
- [x] Comprobar con teclado el paso de todas las asignaciones a una sola y la vuelta a todas.

✅ Pasó en Chrome con los estilos globales, los componentes reales y datos ficticios. No se realizaron solicitudes externas.

```text
Chrome 158.0.8127.108
1056 px light | teclado Tab, ↓ #8, ↑ todas | backgroundImage SVG True, margen derecho 32px, alto 44 px | títulos y filas x=[49] px | desborde documento y panel [0, 0] px | red 0
390 px dark | teclado Tab, ↓ #8, ↑ todas | backgroundImage SVG True, margen derecho 32px, alto 44 px | títulos y filas x=[25] px | desborde documento y panel [0, 0] px | red 0
CHROME_EXIT=0
```

### Entregas y acuerdos

Primera vertical: empresas, asignaciones, entregas y liquidaciones
persistentes. Rol externo contractual, organización y proyecto comprobados
en servidor. La ruta propia consulta contratos vigentes de la identidad
autenticada. La sesión no abre endpoints de módulos internos. La vista
oculta datos al fallar la consulta y revalida permisos cada 15 segundos
mientras está activa; cambiar sesión limpia el caché de consultas.

Flujos aplicó Frontend Design a la jerarquía del panel integrado y Web Design
Guidelines a etiquetas, foco y estados. QA aportó las pruebas HTTP iniciales.
Kage conservó autenticación, aislamiento y migración, y completó la regresión
externa. Pasó `2 passed in 3.60s` con SQLite: A/B, misma cuenta con dos empresas,
acceso directo denegado al revocar, y sin membresías internas.
La persistencia se comprobó reabriendo SQLite en otro proceso para la primera
vertical. El navegador del frente contractual quedó sin evidencia en este corte.
Hibiki recuperó Docker y ejecutó `alembic upgrade head` en PostgreSQL 16 aislado desde cero (código 0, revisión `20261221_07`). Verificó las tablas `alliance_assignments`, `alliance_deliveries`, `alliance_partners` y `alliance_settlements`. También repitió el test HTTP vigente. Esta evidencia cubre exclusivamente la revisión `20261221_07`.

### 12-P-15 · Comparar reglas sin perder los porcentajes pactados · 2026-12-13

- [x] Al pasar de porcentajes a aportes y volver, el borrador conserva los valores de cada participante. Por aportes, el validador genera cero puntos porcentuales para el envío aunque algún porcentaje oculto esté incompleto. Por porcentaje, se exige un total de 100 % y se validan los decimales. Se mantienen las reglas del servidor para distribuir los importes y registrar los acuerdos.

**Falló antes del ajuste** en la base `7cc570c`. Reproducción con datos ficticios.

```text
Porcentaje pactado ['33,33', '66,67'] ['120,50', '5,40'] 60 [] 0
Al volver a porcentaje ['0', '0'] ['120,50', '5,40'] 60 [] 0
Guardar borrador ['0', '0'] ['120,50', '5,40'] 60 ['Los porcentajes de participación deben sumar 100 %.'] 0
✖ por aportes se envían ceros aunque los porcentajes ocultos estén vacíos o mal escritos (4.6359ms)
```

**Pasó después del ajuste** en la copia aislada del frontend con las dependencias locales.
Se ejecutó `node --test "tests/*.mjs"`, ESLint sobre los archivos modificados con
`--max-warnings 0` y `tsc --noEmit`. La prueba de navegador usa React Query
y datos simulados para verificar la interacción del formulario sin cargar los estilos CSS.

```text
✔ un cambio rechazado conserva las consultas y permite reintentar (874.6602ms)
ℹ tests 97
ℹ suites 0
ℹ pass 97
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 26415.0836
SUITE_EXIT=0
ESLINT_EXIT=0
TSC_EXIT=0
Chromium 159.0.8154.6
390 | Ida y vuelta ['33,33', '66,67'] | Envío [3333, 6667] | Aportes [12050, 540] | Costo 6000
390 | Aportes, porcentaje oculto vacío o inválido [0, 0]
390 | Quitar y añadir ['80', '0']
390 | Total 99,99 % ['Los porcentajes de participación deben sumar 100 %.'] POST 0
390 | Total 100 % [[2, 8000], [1, 2000]] | Red 0
1440 | Ida y vuelta ['33,33', '66,67'] | Envío [3333, 6667] | Aportes [12050, 540] | Costo 6000
1440 | Aportes, porcentaje oculto vacío o inválido [0, 0]
1440 | Quitar y añadir ['80', '0']
1440 | Total 99,99 % ['Los porcentajes de participación deben sumar 100 %.'] POST 0
1440 | Total 100 % [[2, 8000], [1, 2000]] | Red 0
PLAYWRIGHT_EXIT=0
```

**No se ejecutó** contra datos reales. La prueba local aísla el componente.
La integración completa se comprueba por separado en el CI del PR.

### Continuación · Reparto de utilidades

El administrador registra un acuerdo mensual por proyecto con ingresos,
aportes y costos aceptados. Cada edición crea una versión. El saldo positivo
se distribuye por porcentajes o aportes, en céntimos y por mayor resto con
desempate por ID de aliado. Una pérdida queda registrada con reparto cero.
La confirmación audita una sola vez, conserva el historial y rechaza una
referencia de costo ya confirmada en el proyecto. El aliado ve únicamente
sus líneas confirmadas. Quedan fuera transferencias, integración bancaria y
conversión de monedas.

- Pasó PostgreSQL 16 desechable: `alembic current` → `20261221_08 (head)`.
- Pasó QA independiente de backend con cuatro pruebas HTTP:
  `4 passed, 2 warnings in 7.01s`. El recorrido con SQLite persistió tras
  abrir otro proceso: A 502/501 céntimos, B cero y acceso de QA a B HTTP 404.
- Pasó Edge con ocho casos de aliado autenticado a 390×844 y 1440×900 en
  ambos temas, con recarga y selección de proyecto. Vista local
  http://127.0.0.1:8997/alianzas. Capturas en TEMP/ninjatech-reparto-alianzas-qa.
- QA y borrador coordinados por Kage. El despacho de interfaz dejó el
  componente y alcanzó el límite de uso antes de informar qué skills aplicó.
- Concurrencia HTTP en PostgreSQL no ejecutada: el recorrido HTTP usó SQLite.
  La confirmación usa el bloqueo de proyecto y un índice único para periodos
  confirmados en PostgreSQL. CI remoto queda a cargo de Hibiki.
- Pasó Edge admin: login y panel de reparto visible en /dashboard/projects/1/centro.

### Continuación · Portal contractual compartido

El login del aliado abre Proyectos en el mismo portal del cliente.
El menú efectivo ofrece Proyectos si existe una asignación contractual.
El detalle del aliado reutiliza entregas y reparto; el servidor conserva
el alcance de organización, proyecto y aliado. /alianzas redirige a
/portal/projects para conservar los enlaces anteriores.

- QA independiente: `7 passed, 2 warnings in 15.07s` en HTTP con dos aliados
  y un cliente. Tras revocar una asignación con la sesión abierta, detalle
  y reparto devolvieron 404. El cliente recibió 403 en el reparto.
- Pasó regresión del menú tras revocación: `1 passed, 2 warnings in 7.07s`.
  Registro de navegación: `8 passed, 2 warnings in 3.91s`.
- Edge con API local y cuentas sintéticas: WIMILINE A/B, QA A y enlace
  directo a B denegado, cliente A/B sin sección de reparto. La ruta anterior
  redirige a Proyectos con las tres cuentas. Preview http://127.0.0.1:8997/login.
- Pasó Edge con sesión abierta: la revocación sintética devolvió HTTP 404 y ocultó el reparto al revalidar. Se restituyó la asignación del fixture.
- Flujos aplicó Frontend Design al portal compartido, UI UX Pro Max a navegación y estados accesibles, y Vercel React Best Practices a consultas separadas por identidad. ESLint y diff --check salieron con código 0.

## 12-P-16 · Subtareas de GitHub en «Mis tareas»

**Qué faltaba.** La sincronización leía los issues en plano. GitHub ya
modela subtareas, pero la plataforma no las veía: una tarea padre y sus
cuatro hijas aparecían como cinco líneas sueltas, sin decir que una colgaba
de otra. El hito iba escondido en una línea de metadatos separada por
puntos, así que para saber de qué fase era una tarea había que leerla
entera.

**Lo que decide el diseño.** Se comprobó contra la API real antes de
escribir nada:

| Dato | ¿De dónde sale? | Coste |
|---|---|---|
| Cuántas subtareas tiene un padre y cuántas van hechas | `sub_issues_summary`, ya viene en el listado | **Ninguno** |
| De qué padre cuelga un hijo | No existe. Ni en el listado ni en el issue individual | Una llamada **por padre**, a `/issues/{n}/sub_issues` |

Por eso solo se pregunta por los issues cuyo resumen dice que tienen
subtareas, y con el tope `_MAX_PADRES = 60`: sin él, un repositorio con
cientos de tareas padre convertiría una lectura en una tormenta de
peticiones.

**El caso que obligó a reestructurar.** El filtro por persona estaba antes
de construir el issue. Si se filtra ahí, una subtarea mía cuyo padre es de
otra persona queda huérfana: se ve la hoja sin saber de qué árbol cuelga.
Ahora se recogen todos, se arma la jerarquía y se filtra al final. Cuando el
padre no es tuyo, su título se muestra como contexto («Parte de #71 · …»),
no como un enlace que invite a entrar en la tarea de otra persona.

**Interfaz.** Las tareas se agrupan por hito, que es la fase del proyecto,
con su recuento por grupo; «Sin hito asignado» va al final. Una subtarea va
justo detrás de la suya, sangrada y con una línea lateral que lo dice sin
texto. El estado pasó de texto suelto a los `badge` que ya usa el resto de
la plataforma. Un padre muestra su avance como barra más cifra.

Reutiliza lo que ya existía en vez de inventarlo: los `badge`, y la curva
`--ease-out` del propio sistema. El `:hover` va tras
`@media (hover: hover) and (pointer: fine)` porque en táctil se dispara al
tocar y se queda pegado; el `:active` baja a `scale(0.995)`, deliberadamente
leve porque esta lista se ve muchas veces al día.

### Evidencia de 12-P-16

| Puerta | Estado | Salida |
|---|---|---|
| `npx tsc --noEmit` | ✅ Pasó | Sin salida: sin errores de tipos |
| `npx eslint . --max-warnings 0` | ✅ Pasó | Sin avisos |
| `npm run build` | ✅ Pasó | Compiló y emitió la tabla de rutas completa |
| `pytest tests/test_subtareas_de_github.py` | ✅ Pasó | `4 passed` |
| Suite completa del backend | ✅ Pasó | `1485 passed, 1 skipped, 61 warnings in 548.62s` |
| La misma suite en `develop` sin el cambio | ✅ Pasó | `1481 passed, 1 skipped, 61 warnings in 701.85s` |

La diferencia entre las dos corridas es **exactamente +4**: las cuatro
pruebas nuevas, y ninguna regresión. Se midió contra `develop` porque un
número de pruebas a secas no distingue «mi cambio no rompe nada» de «aquí ya
había algo roto».

Una corrida anterior dio `35 failed, 140 errors`. No fue el cambio: lancé un
subconjunto **en paralelo** con la suite completa y ambas compitieron por la
misma base. Repetida sola, salió limpia. Queda anotado porque el número
engañoso llegó a escribirse.

Las pruebas corren en un entorno aparte con las versiones fijadas: el sistema
tiene FastAPI 0.116.1 y Python 3.14, y el proyecto fija `fastapi==0.165.0`.
Sin aislarlo, la suite ni siquiera llega a importar `app.main`.

Las cuatro pruebas nuevas se comprobaron **rompiendo la implementación a
propósito** (anulando el mapa de padres y el conteo de subtareas): 3 de 4
fallaron, y las 4 volvieron a pasar al restaurarla. Una prueba que no falla
cuando el código está mal no prueba nada.

Viven en `tests/test_subtareas_de_github.py`, aparte, porque no tocan la
base de datos: `leer_issues` es una lectura pura contra la API.

### Seguimiento de asignaciones de GitHub

| Id | Trabajo | Estado y evidencia |
|---|---|---|
| ~~`12-P-17`~~ | ~~Estado «en curso» para los issues de GitHub~~ | ✅ Etiqueta configurable por repositorio. Ver pruebas de 12-P-17 más abajo. |
| ~~`12-P-18`~~ | Vista de equipo | ✅ Vista por proyecto para administración con filtros y comprobación de acceso propio. |
| ~~`12-P-19`~~ | ~~Pruebas de frontend~~ | ✅ #389 (`931cbec`) incorporó `npm test` al CI antes de compilar. Se usa `node --test "tests/*.mjs"` en `PY-MK/frontend/package.json`. Las pruebas de subtareas están en `tests/github-task-families.mjs`. Ver la evidencia de [33-P-02](33-PLATAFORMA-ENTREGA-Y-AUTOMATIZACION.md). |
| ~~`12-P-20`~~ | ~~La jerarquía en la vista de seguimiento del proyecto~~ | ✅ #398 (`e28491a`) y #401 (`839a2b9`). Implementada en la vista personal del Centro de mando. Las asignaciones del equipo completo siguen en 12-P-18. Evidencia en este módulo |

La vista individual sigue en la suite de asignaciones. La vista del equipo se documenta en 12-P-18 más abajo.

### 12-P-16, 12-P-20 y 22-P-08 · Identificar el padre dentro de la lista visible · 2026-12-13

- [x] Mis tareas y el Centro de mando muestran el repositorio y el número del padre como contexto de cada subtarea. La sangría se aplica solo si el padre ya apareció en la misma lista del proyecto, repositorio e hito después de filtrar. Si pertenece a otra persona o quedó fuera del filtro, se conserva la referencia sin añadir enlaces ni alterar el orden de navegación.

**Falló antes del ajuste** en la base `7cc570c`. Reproducción con datos ficticios.

```text
390 dark | uno/web#45 → Parte de #44 · Diseño | dos/web#45 → Parte de #44 · Diseño | referencias distintas=1 | enlaces=3 ajenos=0 desborde=0 red=0 errores=0
✖ el Centro de mando solo aplica sangría bajo el padre del mismo repositorio e hito (20.3856ms)
✖ una subtarea sin hito conserva el contexto del padre externo sin crearle un enlace (7.8078ms)
✖ Mis tareas conserva el repositorio del padre y quita la sangría si el filtro lo oculta (38.8855ms)
```

**Pasó después del ajuste** en la copia aislada del frontend con las dependencias locales.
Se ejecutó `node --test "tests/*.mjs"`, ESLint sobre los archivos modificados con
`--max-warnings 0` y `tsc --noEmit`. La prueba de navegador usa React Query
y datos simulados.

```text
✔ un cambio rechazado conserva las consultas y permite reintentar (372.1152ms)
ℹ tests 95
ℹ suites 0
ℹ pass 95
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 11924.911
SUITE_EXIT=0
ESLINT_EXIT=0
TSC_EXIT=0
Chrome 158.0.8127.108 final
Contexto Parte de uno/web#44 · Diseño | Parte de dos/web#44 · Diseño | otro hito Parte de uno/web#44 · Diseño
390 dark Centro | referencias distintas=2 | sangría=uno/web#45 (10px) | enlaces=4 Tab+ShiftTab | desborde=0 red=0 errores=0
390 dark Mis tareas | referencias distintas=2 | sangría=uno/web#45 (10px) | enlaces=4 Tab+ShiftTab | Pendientes enlaces=3 sangrías=0 | desborde=0 red=0 errores=0
1050 light Centro | referencias distintas=2 | sangría=uno/web#45 (16px) | enlaces=4 Tab+ShiftTab | desborde=0 red=0 errores=0
1050 light Mis tareas | referencias distintas=2 | sangría=uno/web#45 (16px) | enlaces=4 Tab+ShiftTab | Pendientes enlaces=3 sangrías=0 | desborde=0 red=0 errores=0
```

**No se ejecutó** contra datos reales. La prueba local aísla el componente.
La integración completa se comprueba por separado en el CI del PR.

### 12-P-20 · Issues personales en el Centro de mando · 2026-12-13

- [x] Desplegar «Mis issues de GitHub» en el seguimiento interno de un proyecto. Al abrir se utiliza la misma consulta de «Mis tareas» por usuario. El panel plegado no la inicia. La vista de cliente y su previsualización excluyen el bloque interno.
- [x] Filtrar por identificador de proyecto antes de agrupar por hito y ordenar cada familia por repositorio. Se conserva la referencia al padre como contexto, sin inventar enlaces a otros issues. Mostrar ramas declaradas, estado y avance de subtareas.
- [x] Diferenciar carga, error recuperable, resultado parcial y proyecto sin asignaciones. El indicador de lectura parcial proviene de la consulta personal global. No identifica en qué proyecto falló un repositorio y se omite el total cuando la información está incompleta.

✅ Pasaron las pruebas de seguimiento, sincronización y subtareas sobre SQLite temporal, la suite de Node, ESLint focalizado y TypeScript. Se usó Chromium con el componente interactivo, React Query y datos simulados. Se confirmó la navegación por teclado en ambos temas y la recuperación del panel con Enter.

```text
======================= 55 passed, 5 warnings in 56.54s =======================
PYTEST_EXIT=0
✔ el panel plegado no inicia consultas de perfil ni de GitHub (66.5622ms)
✔ el proyecto filtra antes de agrupar y conserva padres repetidos y ramas por repositorio (84.0543ms)
✔ una subtarea sin hito conserva el contexto del padre externo sin crearle un enlace (9.2183ms)
✔ una lectura parcial no presenta como total ni como vacío el resultado de un proyecto (15.3227ms)
✔ si falla la actualización se ocultan los enlaces en caché hasta recuperar los datos (15.2458ms)
✔ los roles externos no muestran asignaciones aunque hubiera una consulta anterior del mismo usuario (13.4791ms)
✔ al cambiar de usuario no se reutilizan las filas de la consulta anterior (8.015ms)
ℹ tests 51
ℹ pass 51
ℹ fail 0
ℹ skipped 0
SUITE_EXIT=0
ESLINT_EXIT=0
TSC_EXIT=0
Chrome 158.0.8127.108
390 light | Tab diseno#10 > #11 > api#10 > #11 | Shift+Tab api#10 | ajenos 0 | desborde 0 px
390 dark | Tab diseno#10 > #11 > api#10 > #11 | Shift+Tab api#10 | ajenos 0 | desborde 0 px
1440 light | Tab diseno#10 > #11 > api#10 > #11 | Shift+Tab api#10 | ajenos 0 | desborde 0 px
1440 dark | Tab diseno#10 > #11 > api#10 > #11 | Shift+Tab api#10 | ajenos 0 | desborde 0 px
390 px | 503 simulado > Reintentar con Enter > 4 issues | consultas GitHub simuladas 2
390 px | titulo 160, rama 188, hito 120 | desborde 0 px
Peticiones externas 0
CHROME_EXIT=0
```

✅ Se comprobó en memoria que las pruebas detectaran la pérdida del filtro de proyecto, el recuento definitivo en una lectura parcial y la presentación indebida a perfiles externos. Las tres alteraciones se descartaron.

```text
ℹ tests 7
ℹ pass 4
ℹ fail 3
```

⏭️ No se consultó una cuenta vinculada a GitHub ni se cambiaron accesos del equipo. El ejemplo con número 44 es sintético y no comprueba el estado del piloto real.

### Regresión de 12-P-16 · Familias de varios repositorios

Chromium con dos repositorios del mismo hito que repiten los números 10 y 11. A 390 y 1440 px, en claro y oscuro, el orden DOM fue padre A, hijas A, padre B e hija B. Se conservaron la hija con padre externo y la tarea sin metadatos de jerarquía ni hito. En cada combinación Tab recorrió los siete enlaces en ese orden con foco visible y Shift+Tab regresó al anterior. La API se simuló para reproducir las colisiones de números.

### 12-P-17 · Estado por etiqueta en las asignaciones de GitHub · 2026-12-14

Mis tareas y el Centro de mando diferencian pendiente, en curso y cerrado. La [configuración](../../PY-MK/plantillas-repo/README.md#mis-tareas) usa etiquetas ya recibidas. El filtro conserva la jerarquía visible. El hito sigue contando únicamente cierres.

✅ Pruebas locales con SQLite desechable, respuestas de GitHub simuladas y renderizado con datos sintéticos.

```text
pytest -q tests/test_sincronizar_github.py tests/test_subtareas_de_github.py
38 passed, 3 warnings in 13.02s
npm test
ℹ tests 107
ℹ suites 0
ℹ pass 107
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 6240.0098
npm run build
✓ Compiled successfully in 19.9s
  Finished TypeScript in 35.6s ...
✓ Generating static pages using 13 workers (65/65) in 1711ms
```

✅ TypeScript y ESLint global terminaron sin salida, código 0. Node avisó sobre `MODULE_TYPELESS_PACKAGE_JSON`.

⏭️ No se probaron etiquetas con cuentas reales ni se desplegó. El control de acceso y las asignaciones reales quedan intactos.

### 12-P-16 · Subtareas anidadas y coincidencia entre repositorios · 2026-12-12

- [x] Asociar únicamente issues del listado del repositorio consultado, cotejando el identificador de GitHub. La API admite [hijos de otros repositorios](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/adding-sub-issues). No se busca ni se revela información adicional del repositorio externo. El recuento sigue siendo el del resumen del padre en GitHub.
- [x] Dentro del mismo hito, recorrer cada familia en profundidad. Se preservan el padre visible, sus subtareas y sus descendientes en el orden de lectura y teclado. El filtro conserva el contexto de los padres ausentes.
- [x] Cubrir cuatro casos del frontend con el ejecutor de Node existente, primer avance de 12-P-19. Sin nuevas dependencias.

❌ Falló antes del arreglo de backend, con un #22 externo y otro local.

```text
E       AssertionError: assert 20 is None
FAILED tests/test_subtareas_de_github.py::test_un_hijo_de_otro_repositorio_no_se_asocia_por_numero
1 failed, 4 passed in 2.75s
```

✅ Pasó después del arreglo. Se simularon las respuestas de GitHub sin base de datos, con `python -B -m pytest --noconftest -q -o addopts="" -p no:cacheprovider tests/test_subtareas_de_github.py`.

```text
.....                                                                    [100%]
5 passed in 3.03s
```

✅ Pasó `node --test --test-isolation=none tests/github-task-families.mjs`. Node emitió el aviso `MODULE_TYPELESS_PACKAGE_JSON`.

```text
ℹ tests 4
ℹ suites 0
ℹ pass 4
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 188.2886
```

✅ Pasaron TypeScript sin emisión y ESLint sobre los archivos cambiados, ambos con código 0.

⏭️ No se ejecutó una lectura de la cuenta real en producción. Estos casos usan datos ficticios para reproducir colisiones de números.

✅ Pasó Chromium con API simulada, dos repositorios, dos anchos y temas claro y oscuro. Se probaron tanto la lista de siete enlaces como la de nueve con una nieta, filtros de estado y recorrido completo en ambos sentidos. Extracto de la salida multinivel.

```text
{"width":390,"theme":"light","ids":["1:10","1:11","1:15","1:12","1:13","2:10","2:11","1:40","1:50"],"keyboard":true,"reverse":true,"outline":"1px auto rgb(16, 16, 16)"}
{"width":390,"theme":"light","pageOverflow":0,"overlap":false,"indent":10}
{"width":390,"theme":"dark","filters":true}
{"width":1440,"theme":"light","filters":true}
{"width":1440,"theme":"dark","ids":["1:10","1:11","1:15","1:12","1:13","2:10","2:11","1:40","1:50"],"keyboard":true,"reverse":true,"outline":"1px auto rgb(238, 238, 238)"}
{"width":1440,"theme":"dark","pageOverflow":0,"overlap":false,"indent":16}
{"width":1440,"theme":"dark","filters":true}
```

### 12-P-20, 12-P-19 y 22-P-08 · Actualizar los issues propios al sincronizar · 2026-12-13

- [x] Al completar la lectura de todos los repositorios, actualizar la consulta de issues que comparten Mis tareas y el Centro de mando. Si el panel está cerrado y la consulta inactiva, marcarla para su próxima lectura.
- [x] Si la lectura es parcial o falla, si falta el perfil o si la sesión cambia mientras se sincroniza, conservar las consultas personales. El alcance se limita a la clave exacta de la persona que inició la operación.

❌ Antes de la corrección, Node detectó que el panel abierto no volvía a consultar y que el panel cerrado conservaba datos obsoletos como vigentes.

```text
✖ sincronizar con el panel abierto actualiza solo los issues del perfil cargado (197.8414ms)
+ reads: 0
- reads: 1
✖ sincronizar con el panel plegado invalida solo la consulta personal sin volver a pedirla (145.4501ms)
+ stale: false
- stale: true
ℹ tests 16
ℹ pass 14
ℹ fail 2
ℹ skipped 0
```

✅ Después de la corrección, pruebas del frontend sobre la base 996d1da, ESLint de los dos archivos modificados con cero advertencias permitidas y TypeScript sin emitir archivos.

```text
✔ sincronizar con el panel abierto actualiza solo los issues del perfil cargado (264.8871ms)
✔ sincronizar con el panel plegado invalida solo la consulta personal sin volver a pedirla (211.512ms)
✔ si cambia el perfil durante la sincronización no se refrescan los issues de ninguna de las dos cuentas (210.0479ms)
✔ sin perfil o con sincronización parcial o fallida se conservan las consultas de issues (859.2171ms)
ℹ tests 65
ℹ suites 0
ℹ pass 65
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 9120.5599
SUITE_EXIT=0
ESLINT_EXIT=0
TSC_EXIT=0
```

✅ Prueba local de integración con el panel de f9f3f0b (#398) y respuestas simuladas. La primera sincronización cambia el estado de prueba sin pulsar Actualizar issues. Se verificó la recuperación de una lectura fallida con teclado.

```text
Chromium 159.0.8154.6
390 antes | etapa 0% | issue #44 ABIERTO | GET seguimiento 1 | GET issues 1 | red 0
390 Sincronización con GitHub completada | etapa 100% | issue #44 CERRADO | GET seguimiento 2 | GET issues 2 | red 0
390 GET issues 503 sin estado anterior, Reintentar + Enter | etapa 100% | issue #44 CERRADO | GET seguimiento 4 | GET issues 5 | red 0
390 sin lectura adicional en fallo, lectura parcial y panel plegado | caché ajena intacta | errores de página 0
390 cambio de usuario durante sincronización 22 → 93 | GET issues adicionales 0 | invalidaciones personales 0 | red 0
1440 antes | etapa 0% | issue #44 ABIERTO | GET seguimiento 1 | GET issues 1 | red 0
1440 Sincronización con GitHub completada | etapa 100% | issue #44 CERRADO | GET seguimiento 2 | GET issues 2 | red 0
1440 GET issues 503 sin estado anterior, Reintentar + Enter | etapa 100% | issue #44 CERRADO | GET seguimiento 4 | GET issues 5 | red 0
1440 sin lectura adicional en fallo, lectura parcial y panel plegado | caché ajena intacta | errores de página 0
1440 cambio de usuario durante sincronización 22 → 93 | GET issues adicionales 0 | invalidaciones personales 0 | red 0
```

⏭️ No se comprobó la vista con una cuenta real vinculada. El portal solicitó inicio de sesión. Esta prueba no modificó el issue real ni sus asignaciones. El despliegue sigue en pausa.

### 12-P-19 y 22-P-04 · Conservar el avance cuando falla GitHub · 2026-12-13

- [x] El seguimiento y el resumen usan la misma fuente para el porcentaje de la fase, incluso cuando vale cero. Se muestra el avance total por separado. Si falla la actualización del seguimiento, la tarjeta oculta los datos anteriores hasta recuperarse.
- [x] Solo se guardan porcentajes y fechas tras leer todos los repositorios de GitHub del proyecto. La interfaz distingue éxito, lectura parcial y fallo total. El detalle de la última lectura se puede desplegar dentro de la sesión de seguimiento del administrador.
- [x] El lector de hitos sigue la paginación de la respuesta hasta tres páginas. Si aún hay otra página o falla la lectura del manifiesto, conserva la última sincronización completa. Un manifiesto ausente (404) permite buscar por nombre. Se mantiene la prioridad del avance manual.

❌ Antes del cambio, una lectura parcial alteraba la fecha y sustituía el 50 % por 100 % en una etapa, además de eliminar el porcentaje de otra. La lectura de un archivo con 503 se trataba como ausencia. Extractos de las regresiones en SQLite y HTTP simulado.

```text
FAILED tests/test_sincronizar_github.py::test_partial_sync_preserves_last_complete_progress[sin_app]
FAILED tests/test_sincronizar_github.py::test_partial_sync_preserves_last_complete_progress[error]
================ 2 failed, 19 deselected, 2 warnings in 5.25s =================
E   Failed: DID NOT RAISE ValueError
E   Failed: DID NOT RAISE HTTPStatusError
=========== 4 failed, 3 passed, 19 deselected, 2 warnings in 9.88s ============
```

✅ Pasaron `test_sincronizar_github.py`, `test_subtareas_de_github.py` y `test_seguimiento.py` en una base de prueba. La regresión de dos repositorios verifica 50 %, 50 % durante el fallo y 75 % tras recuperar la lectura. Pasaron la suite completa de Node, ESLint de los archivos modificados y TypeScript. Chromium comprobó el HTML del resumen y del detalle con datos simulados.

```text
======================= 64 passed, 5 warnings in 24.15s =======================
PYTEST_EXIT=0
✔ el resumen y el detalle respetan el avance de la fase actual incluso sin tareas (120.9464ms)
✔ una recarga fallida no presenta porcentajes antiguos como actuales (24.9441ms)
✔ la sincronización completa informa los hitos de cada repositorio, incluso si no hay ninguno (254.4953ms)
✔ la sincronización parcial identifica el repositorio que necesita la aplicación (228.3845ms)
✔ una respuesta sin repositorios leídos no anuncia éxito (388.7259ms)
ℹ tests 49
ℹ pass 49
ℹ fail 0
ℹ skipped 0
SUITE_EXIT=0
ESLINT_EXIT=0
TSC_EXIT=0
390 px | resumen = detalle 75%, 20%, 0%, 100%, 25%, 0% | desborde 0 px | solicitudes 0
1440 px | resumen = detalle 75%, 20%, 0%, 100%, 25%, 0% | desborde 0 px | solicitudes 0
```

⏭️ No se ejecutó sincronización sobre repositorios o clientes reales. Se probaron las notificaciones en Node con TanStack Query y respuestas simuladas. El límite de tres páginas se mantiene para acotar las peticiones.

### 12-P-19 · Rechazar recuentos inválidos de GitHub · 2026-12-16

Un hito sin título útil o con un contador negativo, booleano, decimal o de texto deja la lectura incompleta. La respuesta identifica el repositorio con error. No se guarda un porcentaje parcial ni se cambia la hora de la última sincronización correcta. El entero cero sigue siendo un valor válido.

**Prueba de regresión.** El caso de Desarrollo usa 5 de 21 cierres (24 %), después simula un dato booleano y verifica que se conserva tanto el porcentaje como la fecha. Cuando GitHub vuelve a entregar un recuento válido con cero cierres, el avance baja correctamente al 0 %.

```text
E   AssertionError: assert 'ok' == 'error'
=========== 6 failed, 2 passed, 46 deselected, 2 warnings in 13.77s ===========

python -B -m pytest -q -p no:cacheprovider --disable-warnings --tb=short tests/test_sincronizar_github.py tests/test_tracking_github_progress.py tests/test_subtareas_de_github.py tests/test_seguimiento.py tests/test_idea_private_projects.py tests/test_seed_cartera_real.py tests/test_order_import.py
================= 119 passed, 5 warnings in 177.50s (0:02:57) =================
```

La primera salida es anterior al arreglo. Las 119 pruebas posteriores usaron SQLite desechable y respuestas HTTP simuladas sin acceso a datos reales.

### 12-P-19 · Recuentos por hito en Mis tareas · 2026-12-12

- [x] Distinguir una tarea sin hito de un hito real llamado «Sin hito asignado». La ausencia de hito conserva el valor nulo hasta el renderizado y el grupo va al final. La fase con nombre aparece como Hito «Sin hito asignado».
- [x] Contar solo las tareas visibles tras filtrar y eliminar duplicados dentro del hito. Se conserva el orden de las familias y se mantienen separadas las tareas del mismo número en distintos repositorios.
- Evidencia en `PY-MK/frontend/src/lib/github-task-families.ts` (groupGitHubTasks), `src/app/(admin)/dashboard/mis-tareas/page.tsx` y `tests/github-task-families.mjs:33`.

❌ Antes del ajuste, con dos tareas ficticias se esperaba un grupo por cada caso. La vista los mezclaba.

```text
Grupos antes del ajuste: 1
```

✅ Pasaron las siete pruebas de `node --test --test-isolation=none tests/github-task-families.mjs`, la suite del frontend, ESLint sobre el cambio, TypeScript sin emisión y `git diff --check`. Node emitió la advertencia MODULE_TYPELESS_PACKAGE_JSON. Extracto de la ejecución.

```text
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 132.6322
....................
...
Suite de Node OK
ESLint OK
TypeScript OK
```

⏭️ No se ejecutó una consulta contra una cuenta real, ni se alteraron datos. Esta corrección solo modifica la presentación y agrupación de las tareas que ya devuelve la API.

❌ La primera copia de prueba no compiló al omitir el adaptador de sesión.

```text
Module not found: Can't resolve '@/lib/auth'
```

✅ Pasó la verificación en Edge con Playwright tras simular la fábrica de claves de consulta. La copia temporal usó la página, la agrupación y el CSS del cambio, con un diseño contenedor mínimo y tres rutas simuladas.

```text
390 px | Todos | 2 issues | Hito «Sin hito asignado» = 1 de 1 / Sin hito asignado = 0 de 1
390 px | Pendientes | 1 issue | Sin hito asignado = 0 de 1
390 px | Hechas | 1 issue | Hito «Sin hito asignado» = 1 de 1
390 px | En curso | 0 issues |
390 px | Restablecido | 2 issues | Hito «Sin hito asignado» = 1 de 1 / Sin hito asignado = 0 de 1
390 px | desborde de grupos = 0 px | 3 rutas simuladas | 0 llamadas externas o mutaciones
1440 px | Todos | 2 issues | Hito «Sin hito asignado» = 1 de 1 / Sin hito asignado = 0 de 1
1440 px | Pendientes | 1 issue | Sin hito asignado = 0 de 1
1440 px | Hechas | 1 issue | Hito «Sin hito asignado» = 1 de 1
1440 px | En curso | 0 issues |
1440 px | Restablecido | 2 issues | Hito «Sin hito asignado» = 1 de 1 / Sin hito asignado = 0 de 1
1440 px | desborde de grupos = 0 px | 3 rutas simuladas | 0 llamadas externas o mutaciones
```

### 12-P-21 · Comprobar Leyenda 7 · 2026-12-16

- [x] Al convertir la idea de cartera, enlazar [Leyenda 7](https://github.com/marksato13/leyenda-7) una sola vez. La repetición conserva las ediciones y los proyectos existentes.
- [x] El modo específico `--leyenda-privada RESPONSABLE_ID SERVICIO_ID` de `app.db.seed_cartera_real` procesa solo este proyecto. Requiere un superadministrador activo y un servicio de Desarrollo con área y tipo válidos de la organización. Comprobar que el resto de administradores de la línea solo ve el resumen. No asigna permisos en GitHub.
- [x] En un proyecto ya creado, revisar el vínculo desde el panel. El modo privado no completa ni reemplaza un equipo existente. La carga general sin opciones sigue siendo distinta de la carga privada.

❌ El primer ensayo en SQLite desechable detectó una fila ajena al proyecto. Se limitó la carga privada a Leyenda 7.

```text
FAILED tests/test_idea_private_projects.py::test_leyenda_private_seed_only_creates_the_chosen_project
{'prospectos': 1} != {'prospectos': 0}
```

✅ Pasó tras corregir el alcance, con dos organizaciones de prueba y una segunda ejecución sin duplicados.

```text
pytest -q tests/test_seed_cartera_real.py tests/test_idea_private_projects.py tests/test_ideas_de_proyecto.py
25 passed, 2 warnings in 19.76s
```

⏭️ No se ejecutó una carga real, migración, cambio de acceso ni despliegue. La consulta pública del repositorio no encontró hitos ni `ninjatech.json` en la rama predeterminada. Enlazar la URL no habilita por sí solo la lectura de tareas de GitHub.

## 12-P-21 · Desde la idea hasta el seguimiento privado · 2026-12-14

**Estado** Implementado y comprobado en local. Pendiente de revisión y despliegue.

- [x] Convertir una idea con resumen y URL de GitHub válidos en una sola transacción. El autor queda como único responsable. Una segunda conversión responde 409.
- [x] Separar el resumen editorial de la descripción privada. Probar acceso con dos organizaciones y dos administradores, también al abrir el enlace directo, la lista de equipo y el seguimiento.
- [x] Comprobar el avance automático de 12-P-19 / 22-P-04 con el backend real y datos sintéticos de GitHub. Una lectura completa refresca la etapa de la vista administrativa. El avance global pondera las etapas. El portal del cliente usa lo guardado. Consultar no escribe y la sincronización explícita conserva su auditoría.
- [x] Extender el buzón de 12-P-14 con avisos de reunión y descarga de calendario. El equipo indica asunto, inicio en Lima, duración, medio y enlace HTTPS opcional. El cliente decide si lo incorpora a su calendario. No hay envío externo ni creación de salas.
- [x] Integrar los controles de 02-P-07, incluyendo la ficha técnica desplegable y el acceso de equipo.

### Reproducción

Crear dos ideas internas en una organización de prueba y convertirlas con «Solo el equipo y el superadmin». Comprobar desde un administrador de la misma línea que solo aparecen nombre y resumen en «Otros proyectos de tus líneas». Verificar que un administrador de otra línea no los ve. En un proyecto de prueba distinto, asociar el hito Desarrollo con 16 incidencias abiertas y 5 cerradas. Abrir el centro de proyecto y comprobar que la etapa muestre 24 %. Enviar un aviso al cliente de prueba para las 10:30 de Lima con duración de 30 minutos. Descargar el calendario y contrastar con 15:30 a 16:00 UTC.

### Evidencia de verificación

✅ API y permisos. Resultado de las pruebas de conversión, líneas y lectura de hitos, con roles sintéticos.

```text
57 passed, 3 warnings in 87.49s (0:01:27)
20261221_09 (head)
20261221_09 SQLite upgrade + downgrade OK
```

❌ La primera ejecución global desde una carpeta temporal ajena al backend omitió la configuración relativa de Alembic y las librerías del subproceso de exportación.

```text
ModuleNotFoundError: No module named 'fastapi'
alembic.util.exc.CommandError: No 'script_location' key found in configuration.
5 failed, 1503 passed, 1 skipped, 62 warnings in 543.51s (0:09:03)
```

✅ Repetición de los cinco archivos con la configuración del proyecto y el entorno de Python 3.12. A continuación se repartieron los 170 archivos de la suite en cuatro grupos disjuntos con bases SQLite independientes.

```text
65 passed, 2 warnings in 24.16s
370 passed, 23 warnings in 122.54s (0:02:02)
427 passed, 9 warnings in 175.94s (0:02:55)
376 passed, 1 skipped, 22 warnings in 176.32s (0:02:56)
335 passed, 14 warnings in 96.38s (0:01:36)
```

✅ Navegador con sesión real de prueba, Chrome y API local. Nueve vistas a nueve anchos desde 320 a 1920 px. El selector de Cliente se verificó por rol y nombre accesible después de que la primera búsqueda por texto incluyera todas las opciones.

```text
PILOTO closed=5 total=21 percent=24 ESCRITURAS_ETAPAS=0
RESUMEN_OTRO_ADMIN=OK sin acceso al detalle
NAVEGADOR_DESARROLLO 1
AVISO_LOCAL=OK
CLIENTE_LOCAL=OK CALENDARIO=OK LIMA_10:30-11:00
{'checked': 81, 'expected': 81, 'github_get': 2, 'phase_writes': 0, 'failures': 0, 'seconds': 25.8}
```

✅ Frontend. Compilación de Next, TypeScript, ESLint sin avisos y pruebas de Node.

```text
✓ Compiled successfully in 8.7s
Finished TypeScript in 14.0s ...
✓ Generating static pages using 13 workers (65/65) in 2.5s
ESLint=0
ℹ tests 125
ℹ suites 0
ℹ pass 125
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 4824.3354
```

✅ Gitleaks sobre código y pruebas antes de adjuntar esta evidencia.

```text
INF no leaks found
```

⏭️ PostgreSQL local sin ejecutar. Docker Desktop estaba apagado. La prueba de creación desde cero e idempotencia se reserva para el servicio efímero de CI.

```text
ALEMBIC_TEST_DATABASE_URL no apunta a PostgreSQL efímero
```

⏭️ Semgrep, Trivy, auditoría de dependencias y Playwright del pipeline se comprueban en CI. No se ejecutó ninguna migración sobre datos de usuarios ni un despliegue.

## 12-P-22 · Acceso directo y alcance del buzón · 2026-12-14

| Compromiso | Estado | Evidencia |
| --- | --- | --- |
| ~~12-P-21~~ | Implementado | [#410](https://github.com/marksato13/ninjasec-platform/pull/410) y detalle de la prueba en la sección anterior. |
| ~~12-P-22~~ | Implementado | El destino `?seccion=alianzas` o `?seccion=inbox` queda primero y recibe el foco. Se reutilizan los mismos componentes del centro de mando. El resumen restringido no incluye estos enlaces. |

El dato `has_client` viaja en la respuesta autorizada de seguimiento sin incluir la identidad del cliente. Inbox explica quién lee el historial ahora y qué pasará si se vincula un cliente. El calendario se descarga manualmente.

**Pruebas de la rama de accesos**

✅ Pytest con SQLite desechable, en las suites de Alianzas, portal, reparto, Inbox, avance de GitHub, ideas privadas y seguimiento. Los avisos son de obsolescencia en dependencias.

```text
45 passed, 4 warnings in 58.66s
```

✅ Pruebas de frontend, ESLint sin advertencias y compilación de producción.

```text
ℹ tests 133
ℹ pass 133
ℹ fail 0
TEST=0 LINT=0
✓ Generating static pages using 13 workers (65/65) in 2.2s
```

El acceso a Alianzas requiere gestión del equipo y permiso de escritura. Con lectura, el buzón conserva los mensajes, las tareas ya vinculadas y el calendario, sin ofrecer acciones de escritura.

✅ Navegación de Playwright sobre el frontend compilado y una API simulada, con carga en frío, recarga y regreso al resumen. El 24 % corresponde a la etapa, el 18 % al total ponderado del ejemplo.

```text
390 px | equipo | Resumen > Inbox > Resumen > Inbox > Alianzas > Inbox | borrador conservado | foco OK | escrituras=0
1440 px | solo resumen | nombre y resumen visibles | atajos=0 | lecturas de Inbox y Alianzas=0 | detalle 404 simulado sin atajos | escrituras=0
390 px | alianzas | frío | foco=centro-alianzas | y=160 | desborde=0 px
390 px | inbox | resumen=18% | Desarrollo=5/21 (24%) | aviso interno=OK | escrituras=0 | externos bloqueados=0
1440 px | alianzas | recarga | foco=centro-alianzas | y=160 | desborde=0 px
1440 px | inbox | resumen=18% | Desarrollo=5/21 (24%) | aviso interno=OK | escrituras=0 | externos bloqueados=0
```

⏭️ No se enviaron mensajes ni se registraron pagos en producción. Las operaciones de escritura se validan con datos desechables. Los controles de CI de la integración se verifican en GitHub.

### 12-P-18 · Tareas repetidas entre páginas de GitHub · 2026-12-16

- [x] Comprobar con respuestas simuladas de Leyenda 7 y py-00 que el mismo número de tarea en dos repositorios da dos tareas distintas. Si GitHub devuelve la misma fila en dos páginas de un repositorio, se conserva una copia en el orden de lectura. Los pull requests no entran en la lista.
- [x] Señalar como no disponible el repositorio que devuelve versiones contradictorias del mismo issue o filas incompletas. «Mis tareas» y el equipo conservan los demás repositorios. Solo el equipo ve la tarea sin asignar.
- [x] Validar la estructura de la página, el número, título, estado, responsables, hito y contadores de subtareas antes de consultar la jerarquía. Sin cambios en los permisos ni escrituras remotas.

- [x] Mantener el listado si llegan vínculos opcionales dañados. Solo los identificadores enteros positivos que ya pertenecen al repositorio vinculan una subtarea con su padre.

❌ La prueba de subtareas reprodujo un fallo ante un elemento nulo antes del ajuste.

```text
E   AttributeError: 'NoneType' object has no attribute 'get'
================= 1 failed, 5 deselected, 2 warnings in 4.09s =================
```

❌ Antes de la corrección, el caso de páginas solapadas duplicaba «Partidas». También fallaron las ocho entradas incompletas.

```text
E     At index 1 diff: 'Partidas' != 'Seguimiento'
================ 9 failed, 54 deselected, 2 warnings in 20.34s ================
```

✅ Después, desde `PY-MK/backend` con SQLite desechable y GitHub simulado

```text
pytest -q tests/test_sincronizar_github.py -k 'leyenda_issue or incomplete_issue_page'
================ 9 passed, 54 deselected, 2 warnings in 12.34s ================
python -B -m pytest -q -p no:cacheprovider --disable-warnings --tb=short tests/test_sincronizar_github.py tests/test_tracking_github_progress.py tests/test_subtareas_de_github.py tests/test_seguimiento.py tests/test_idea_private_projects.py tests/test_seed_cartera_real.py tests/test_order_import.py tests/test_manifiesto_de_repositorio.py tests/test_catalogo_plantillas.py
================= 166 passed, 5 warnings in 133.74s (0:02:13) =================
TEST_EXIT=0
SQLITE_TEMP_REMOVED=True
```

⏭️ No se consultaron tareas ni bases reales en esta prueba. Los ejemplos de tareas y usuarios son ficticios.

## 12-P-18 · GitHub del equipo · 2026-12-14

En **Proyectos → Centro de mando → GitHub del equipo**, los administradores que gestionan el proyecto pueden consultar responsables, estado, hito, repositorio, rama y dependencias. El acceso de solo resumen no habilita esta consulta. Se comprueba la concesión de la cuenta del administrador, la colaboración en GitHub y la habilitación del repositorio. Los repositorios que no se pueden leer se cuentan por separado. «Mis tareas» mantiene su alcance personal. La gestión de tareas internas se realiza en la vista del equipo de Mis tareas.

✅ Verificación local del cambio con datos ficticios

```text
48 passed, 3 warnings in 8.36s
ℹ tests 143
ℹ pass 143
ℹ fail 0
ℹ skipped 0
NODE=0 LINT=0 TSC=0 DIFF=0
```

⏭️ Sin escrituras de prueba sobre producción. [Pruebas del candidato integrado](33-PLATAFORMA-ENTREGA-Y-AUTOMATIZACION.md#pruebas-de-equipo-documentos-y-trazabilidad).

## Comercial · Ideas de proyecto

| Pendiente | Trabajo | Evidencia |
| --- | --- | --- |
| ~~12-P-23~~ | Buscar por título, problema, servicio o tecnología. Preservar vínculos ocultos y validar permisos de destino antes de crear proyectos. | ✅ [Pruebas y alcance](COMERCIAL.md) |

## 12-P-24 · Finanzas de Alianzas · 2026-12-14

| Pendiente | Trabajo | Evidencia |
| --- | --- | --- |
| ~~12-P-24~~ | ~~Separar las finanzas de la administración de aliados, asignaciones y entregas~~ | ✅ Implementado y verificado en local con datos de prueba. [Requisitos](../PLANIFICACION/12-MODULO-PROYECTOS.md#12-p-24--finanzas-de-alianzas). |

El servidor comprueba `projects.alliance_finances` y `projects.view_budget` para el administrador. El primero se concede por rol y puede revocarse. Si falta alguno, se conservan las tareas administrativas autorizadas y se bloquean las consultas y escrituras financieras del proyecto. Los aliados y las personas con asignación contractual conservan únicamente su alcance propio.

El [panel de Alianzas](../../PY-MK/frontend/src/components/tracking/project-alliances.tsx) exige `can_view_finances` explícito. El equipo abre **Finanzas** para mostrar las liquidaciones que recibió con el detalle. Solo entonces se monta el reparto si corresponde. En lectura, el equipo autorizado puede ver las liquidaciones sin formularios ni gestión del reparto. La [clave de consulta](../../PY-MK/frontend/src/lib/query-keys.ts) incluye el rol, la identidad, el proyecto y la vista. Una actualización fallida del detalle retira los importes en pantalla.

✅ Pasaron las pruebas de API con SQLite aislado en `test_alliances`, `test_alliance_portal`, `test_alliance_profit`, `test_accesos_niveles` y `test_editar_y_relacionar_proyectos`.

```text
62 passed, 8 warnings in 27.79s
```

✅ Pasaron `node --test --test-isolation=none tests/alliance-assignments.mjs tests/profit-agreement.mjs tests/settlement-amount.mjs`, TypeScript sin emisión, ESLint de los archivos modificados y `git diff --check`. Node emitió el aviso `MODULE_TYPELESS_PACKAGE_JSON`. Las [pruebas de la interfaz](../../PY-MK/frontend/tests/alliance-assignments.mjs) cubren la señal ausente o denegada, el filtro de asignación, la vista del cliente y la pérdida de acceso.

```text
ℹ tests 21
ℹ suites 0
ℹ pass 21
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 2574.6449
FOCUSED_EXIT=0
TSC_EXIT=0
ESLINT_EXIT=0
DIFF_EXIT=0
```

✅ Pasaron once escenarios de renderizado estático con los componentes reales de Alianzas y reparto, React Query y datos sintéticos. Las primeras columnas indican usuario, proyecto y rol. El recuento corresponde a los observadores de la consulta de reparto. Las dos últimas cifras indican si el HTML contiene liquidaciones y costos.

```text
25 7 admin inicial | observadores de reparto=0 | liquidación=0 | costos=0
25 7 admin abrir | observadores de reparto=1 | liquidación=1 | costos=1
25 7 admin sin permiso | observadores de reparto=0 | liquidación=0 | costos=0
25 7 admin abrir error de detalle | observadores de reparto=0 | liquidación=0 | costos=0
25 7 admin abrir error de reparto | observadores de reparto=1 | liquidación=1 | costos=0
25 7 admin abrir solo lectura | observadores de reparto=0 | liquidación=1 | costos=0
26 7 admin solo caché anterior | observadores de reparto=0 | liquidación=0 | costos=0
25 8 admin solo caché anterior | observadores de reparto=0 | liquidación=0 | costos=0
25 7 partner solo caché anterior | observadores de reparto=0 | liquidación=0 | costos=0
25 7 partner inicial | observadores de reparto=1 | liquidación=1 | costos=1
25 7 partner error de detalle | observadores de reparto=0 | liquidación=0 | costos=0
SSR_EXIT=0
```

⏭️ No se ejecutó la prueba de navegador. El entorno restringido devolvió `PermissionError: [WinError 5] Acceso denegado` y la revisión automática no pudo autorizar Edge por falta de créditos. Quedaron sin comprobar la navegación por teclado, la presentación en móvil y escritorio y las solicitudes de red en vivo. No se registraron pagos ni se verificó producción.


### 12-P-19 y 12-P-21 · Leyenda 7 y el hito Desarrollo · 2026-12-16

La carga privada puede asignar una línea Dev sin categoría comercial. En ese caso el seguimiento presentaba Implementación y omitía el hito Desarrollo. El cálculo ahora toma la familia de la línea del proyecto. Si falta el vínculo a una línea, consulta el área. Cuando no obtiene una familia reconocida, conserva la categoría comercial. Los nombres ya personalizados y los porcentajes manuales mantienen su precedencia. Ver [criterio de líneas](../PLANIFICACION/34-MODOS-NINJA-SEC-Y-NINJA-DEV.md).

**Regresión antes de corregir**

```text
FAILED tests/test_idea_private_projects.py::test_leyenda_uses_project_line_for_github_progress
FAILED tests/test_idea_private_projects.py::test_phase_line_precedence
================= 2 failed, 3 deselected, 2 warnings in 8.77s =================
```

**Pruebas locales después de corregir**

```text
python -B -m pytest -q -p no:cacheprovider --disable-warnings --tb=short tests/test_idea_private_projects.py tests/test_seed_cartera_real.py tests/test_tracking_github_progress.py tests/test_sincronizar_github.py tests/test_seguimiento.py tests/test_fases.py tests/test_levantamiento_de_requisitos.py tests/test_requisitos_de_un_caso.py
================= 133 passed, 5 warnings in 83.83s (0:01:23) ==================
```

Se probó además la ruta completa en SQLite desechable con respuestas HTTP de GitHub simuladas y el manifiesto del [borrador del juego](https://github.com/marksato13/leyenda-7/pull/1) (`56b7540`). Dos cargas dejaron una idea, un proyecto privado y un responsable. La primera lectura sin hitos devolvió el avance vacío. Tras simular una asignación y 5 cierres de 21, el responsable vio la tarea en curso y el seguimiento mostró 24 % antes y después de guardar. Otro administrador quedó fuera del detalle. El porcentaje corresponde al ejemplo de prueba. La existencia de tareas reales en GitHub y la activación en una base persistente requieren comprobación independiente.

```text
======================== 1 passed, 2 warnings in 6.11s ========================
```

### 12-P-18, 12-P-19 y 22-P-08 · Renombre de GitHub · 2026-12-16

- [x] El nombre anterior de la plataforma y `marksato13/py-00` resuelven al mismo repositorio (ID 1470764279). Consultar conserva el ID interno y los permisos sin escribir en la base. Guardar usa la dirección vigente. No se siguen redirecciones con credenciales.
- [x] No duplicar hitos ni issues al convivir ambos vínculos. Comprobar el último permiso de cada cuenta, la rama, la tarea padre y el hito. Invalidar el avance y las tareas afectados al añadir, cambiar o retirar el enlace.
- [x] Actualizar los destinos predeterminados de instalación sin ejecutar los scripts. Las instalaciones existentes y sus remotos no se modifican automáticamente.

❌ Falló antes de corregir el renombre en la batería seleccionada.

```text
At index 1 diff: 'ninjasec-platform' != 'py-00'
5 failed, 9 passed, 31 deselected, 2 warnings in 14.74s
```

✅ Pasó con SQLite desechable y GitHub simulado. Se verificó Desarrollo al 24 % con 6 de 25 issues. Primera ejecución sobre sincronización, subtareas, repositorios, accesos, ideas privadas, seguimiento e ideas. Segunda ejecución tras reforzar la concesión vigente, sobre sincronización, accesos y tareas. Los conjuntos se solapan.

```text
113 passed, 5 warnings in 140.73s (0:02:20)
63 passed, 3 warnings in 25.84s
```

✅ Pasó en frontend con las dependencias locales disponibles. Pruebas de repositorios, avance, issues y familias. Validación de sintaxis de los dos scripts con Bash sin ejecutarlos.

```text
ℹ tests 47
ℹ pass 47
ℹ fail 0
ℹ skipped 0
Lint: 0
activar syntax 0
instalar syntax 0
```

⏭️ No se ejecutó la sincronización autenticada con la GitHub App de producción. El repositorio público respondió HTTP 200 y el nombre anterior HTTP 301. En la consulta no había hitos. El 24 % comprueba la fórmula, no representa el avance real de py-00. El build y las puertas integrales quedan en CI.

### 12-P-18 · Segundo renombre de GitHub · 2026-12-24

- [x] `ninjasec-platform` y `py-00` resuelven a `ninjatech-py-plataforma`. `leyenda-7` resuelve a `ninjadev-juego-leyenda-7`. Se añaden otros tres repositorios públicos ya renombrados. Los homónimos de otras cuentas no cambian y no se siguen redirecciones con credenciales.
- [x] Actualizar la dirección que usa la carga inicial y los destinos predeterminados de instalación. Los enlaces ya guardados no se reescriben en la base.
- [ ] Renombrar `py-00` y `leyenda-7` en GitHub justo antes de desplegar este cambio. Entre un paso y otro la sincronización de esos dos repositorios no está disponible.
- [ ] Comprobar la sincronización con la GitHub App de producción después del despliegue.

❌ Falló con el código anterior, sobre las pruebas del renombre.

```text
10 failed, 11 passed, 47 deselected in 9.28s
```

✅ Pasó con SQLite desechable y GitHub simulado, en tres grupos: sincronización, subtareas y avance; ideas y carga inicial; seguimiento y fases.

```text
78 passed, 1 warning in 27.86s
19 passed in 15.40s
45 passed, 2 warnings in 35.67s
```

⏭️ No se ejecutó la suite completa en local. Queda en CI.

### 12-P-17 · Comprobación del manifiesto de py-00 · 2026-12-16

El validador admite la etiqueta de progreso que usa Mis tareas y un directorio raíz opcional para monorrepos. En py-00, las carpetas de la plantilla se comprueban desde `PY-MK/`. Las dos excepciones documentales figuran en `ninjatech.json`. Las rutas que salen del árbol y los enlaces simbólicos siguen rechazándose.

Evidencia local en Windows con Python 3.14.3 y SQLite desechable.

```text
python -B PY-MK/plantillas-repo/comprobar_estructura.py .
Estructura correcta: todas las carpetas obligatorias presentes o justificadas.

cd PY-MK/backend
python -B -m pytest -q -p no:cacheprovider tests/test_manifiesto_de_repositorio.py tests/test_catalogo_plantillas.py tests/test_sincronizar_github.py::test_personal_issue_progress_labels tests/test_sincronizar_github.py::test_el_manifiesto_dice_que_hito_es_de_que_etapa tests/test_sincronizar_github.py::test_sin_manifiesto_se_busca_por_nombre_o_clave
================= 42 passed, 2 warnings in 117.34s (0:01:57) ==================
```

El validador revisa el contrato del repositorio. El acceso efectivo a GitHub y el contenido de la base de datos se verifican por separado.
