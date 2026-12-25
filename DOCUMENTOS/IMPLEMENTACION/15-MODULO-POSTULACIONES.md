# Implementación — Módulo Postulaciones

> Basado en: `PLANIFICACION/15-MODULO-POSTULACIONES.md`
> Documentado retroactivamente: 2026-08-05 (módulo ya construido)

---

## Checklist de implementación

### Entidades y persistencia

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 1 | Modelo `JobApplication` con 8 estados | ✅ | `db/models/job_application.py` |
| 2 | Modelo `ApplicationAssignment` (revisor + asignador) | ✅ | `db/models/application_assignment.py` |
| 3 | Modelo `ApplicationReview` (score + recomendación) | ✅ | `db/models/application_review.py` |
| 4 | Modelo `ApplicationNote` con `visibility` | ✅ | `db/models/application_note.py` |
| 5 | Modelo `ApplicationAttachment` | ✅ | `db/models/application_attachment.py` |
| 6 | Modelo `ApplicationEvent` (timeline append-only) | ✅ | `db/models/application_event.py` |
| 7 | Enums `JobApplicationStatus` y `ApplicationRecommendation` | ✅ | `db/models/enums.py` |

### Endpoints

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 8 | `GET /job-applications/` con filtros status/rol/revisor/fechas | ✅ | `modules/recruitment/routers/router.py:98` |
| 9 | `POST /job-applications/` **público** — fuerza estado `new` | ✅ | `router.py:152` |
| 10 | `GET /{id}` con guard de acceso | ✅ | `router.py:167` |
| 11 | `PATCH /{id}` cambio de estado | ✅ | `router.py:183` |
| 11.1 | Cambio a `hired` crea `User` collaborator + `CollaboratorProfile` con `source_application_id` | ✅ | `modules/recruitment/routers/router.py` · `db/models/collaborator_profile.py` |
| 11.2 | Email duplicado al contratar devuelve 409 y conserva la postulación sin cambiar | ✅ | `modules/recruitment/routers/router.py` · `tests/test_hired_application_conversion.py` |
| 12 | `POST /{id}/assignments` — solo admin/super_admin | ✅ | `router.py:241` |
| 13 | `GET /{id}/assignments` | ✅ | `router.py:303` |
| 14 | `POST /{id}/reviews` + `GET /{id}/reviews` | ✅ | `router.py:329` / `:382` |
| 15 | `POST /{id}/notes` + `GET /{id}/notes` | ✅ | `router.py:405` / `:448` |
| 16 | `POST /{id}/attachments` + `GET /{id}/attachments` | ✅ | `router.py:469` / `:512` |
| 17 | `GET /{id}/timeline` | ✅ | `router.py:538` |

### Permisos y aislamiento

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 18 | Collaborator solo ve sus asignadas (filtro en el query, con `join` + `distinct`) | ✅ | `router.py:114-123` |
| 19 | Acceso denegado devuelve **404**, no 403 (no filtra existencia) | ✅ | `router.py:_ensure_application_access` |
| 20 | Filtro `reviewer_id` restringido a admin/super_admin | ✅ | `router.py:126-135` |

### Frontend

| # | Requisito | Estado | Archivos |
|---|-----------|--------|----------|
| 21 | Listado backoffice con 5 filtros | ✅ | `(admin)/dashboard/applications/page.tsx` |
| 22 | Etiquetas de estado en español | ✅ | `applications/page.tsx` → `statusOptions` |
| 23 | Vista portal de postulaciones | ✅ | `(portal)/portal/applications/page.tsx` |
| 24 | Badges de estado con `getStatusBadgeClass` | ✅ | `lib/role-utils.ts` |

---

## Pendientes detectados

| # | Pendiente | Prioridad | Detalle |
|---|-----------|-----------|---------|
| ~~15-P-01~~ | ~~**Conversión `hired` → Colaborador**~~ | — | ✅ **Resuelto 2026-08-09**: al cambiar una postulación a `hired`, `update_job_application_status()` crea automáticamente el `User` con rol `collaborator` y su `CollaboratorProfile`; el perfil guarda `source_application_id` para trazabilidad con la postulación de origen. Si el email ya existe en `users`, responde 409 y no cambia el estado ni crea perfil. Evidencia: `modules/recruitment/routers/router.py`, `db/models/collaborator_profile.py`, migración de `source_application_id` y `tests/test_hired_application_conversion.py` |
| ~~15-P-02~~ | ~~Upload real de CV~~ | — | ✅ **Resuelto 2026-08-08**: endpoint multipart en `/{id}/attachments/upload`, listado y descarga autenticada. Un PDF actualiza `cv_url`; las URLs externas existentes y la creación de adjuntos por URL continúan válidas. Evidencia: `tests/test_file_storage.py` |
| ~~15-P-03~~ | ~~Puntaje agregado por postulación~~ | — | ✅ El listado devuelve `review_count` y `average_score` en una sola consulta. El agregado excluye revisores de otra organización y la tarjeta muestra el resumen o «Sin evaluar». Evidencia en `modules/recruitment/routers/router.py`, `applications/page.tsx` y `tests/test_application_review_summary.py` (0, 1 y 3 evaluaciones y aislamiento). |
| ~~15-P-04~~ | ~~Notificación por correo al candidato~~ | — | ✅ Aviso opcional al confirmar una transición. Ver pruebas de envío simulado, alcance e historial en 15-P-04. |
| ~~15-P-05~~ | ~~**Rate limiting en el endpoint público**~~ | — | ✅ **Resuelto 2026-08-06**: `app/common/rate_limit.py` — ventana deslizante en memoria, 5 postulaciones/hora por IP, respeta `X-Forwarded-For`. ⚠️ Es por proceso: con varios workers o réplicas hay que migrarlo a Redis o a Caddy. Tests en `tests/test_public_application_rate_limit.py` (4) |
| ~~15-P-06~~ | ~~Vista de detalle con timeline~~ | ✅ **Implementado** | El listado enlaza a la ficha (`PY-MK/frontend/src/app/(admin)/dashboard/applications/page.tsx:255`). La ficha consulta `/timeline` y muestra los eventos en «Historial» (`PY-MK/frontend/src/app/(admin)/dashboard/applications/[applicationId]/page.tsx:37-44,117-126,706-723`; `PY-MK/frontend/src/lib/api/recruitment.ts:22`). Commits `75aaf60` y `0ce1618`; build en `.github/workflows/ci.yml:57-88`. |
| ~~15-P-07~~ | ~~**Nadie se entera de una postulación nueva**~~ | — | ✅ **Resuelto 2026-11-20**: mismo criterio que `08-P-06`. `POST /job-applications/` avisa con nombre, email, puesto y resumen. No confundir con `15-P-04`, que es notificar **al candidato** tras elegir otro estado |
| ~~15-P-08~~ | ~~Ficha: nombres, archivos y borradores~~ | — | ✅ **Resuelto 2026-12-25**: la API devuelve el nombre de quien intervino, volver a asignar cambia el rol, no se asignan cuentas inactivas y los enlaces deben ser web. La ficha sube y descarga archivos con la sesión y conserva lo escrito al cambiar de pestaña. Piezas en `PY-MK/frontend/src/components/postulaciones/`. Pruebas: `tests/test_ficha_de_postulacion.py` y `tests/postulacion-ficha.mjs` |

### 15-P-04 · Aviso de estado al postulante · 2026-12-16

- La ficha permite actualizar el estado sin aviso o confirmarlo junto con un mensaje de texto fijo al correo registrado. La casilla se inicia desactivada. La respuesta de la API distingue cambio sin aviso, sin cambio, aceptación del servidor y fallo de entrega al servidor.
- La petición comprueba la línea, la organización, el rol y el estado que vio el responsable. Se serializan los cambios de la fila en PostgreSQL. Un fallo de conversión al contratar no envía correo. Un fallo de correo conserva la transición y deja constancia separada en historial y auditoría, sin incluir la dirección ni el texto privado.
- El envío se intenta una sola vez por transición confirmada, sin reintentos automáticos. El servidor de correo debe estar configurado. Una interrupción entre el cambio de estado y su aviso requiere comprobar el historial antes de contactar al candidato.

❌ La primera prueba dirigida expuso la ausencia del contrato de aviso. La primera regresión aislada de altas también dependía de que otra suite hubiera creado el rol de cliente. La preparación de estos casos ahora incluye al cliente de su línea y comprueba que el servidor le deniegue la notificación.

```text
E   KeyError: 'notification_status'
=========== 8 failed, 3 passed, 14 deselected, 2 warnings in 15.85s ===========
E   KeyError: 'id'
E   assert 400 == 201
================== 1 failed, 71 passed, 4 warnings in 42.48s ==================
```

✅ Se ejecutaron las pruebas en una copia de trabajo con datos sintéticos, SQLite temporal y envío simulado. La prueba de interfaz empleó la ficha y su cuadro de confirmación en un navegador aislado.

```text
pytest -q -p no:cacheprovider --disable-warnings --tb=short tests/test_postulaciones_por_linea.py tests/test_postulaciones_con_organizacion.py tests/test_public_application_rate_limit.py tests/test_notificaciones_correo.py tests/test_hired_application_conversion.py tests/test_application_review_summary.py tests/test_audit_exports.py tests/test_audit_filtros_fecha_autor.py tests/test_audit_paginacion.py
======================= 73 passed, 4 warnings in 41.19s =======================
TEST_EXIT=0
SQLITE_TEMP_REMOVED=True
node --test tests/candidate-notice.mjs
ℹ tests 5
ℹ pass 5
ℹ fail 0
ℹ duration_ms 2340.8781
TEST_EXIT=0
ESLINT_EXIT=0
NODE_CHECK_EXIT=0
TSC_EXIT=0
CHROMIUM=159.0.8154.6
ADMIN=OK DEFAULT_OFF=OK RESET_ON_STATUS_CHANGE=OK CANCEL_PATCH=0
FAILED_NOTICE=WARNING STATUS_SAVED=OK HISTORY=OK
NO_NOTICE=OK SENT=OK TIMELINE=OK PATCHES=3
UNCHANGED=OK CONFLICT=OK RETRIES=0 CONSENT_RESET=OK
MOBILE=390x844 COLLABORATOR=OK OVERFLOW=0 EXTERNAL_REQUESTS=0 ERRORS=0
MOBILE=320x844 COLLABORATOR=OK OVERFLOW=0 EXTERNAL_REQUESTS=0 ERRORS=0
```

⏭️ Sin mensajes a destinatarios reales, despliegue ni escrituras en bases persistentes. La prueba local con SQLite comprueba la repetición secuencial. No simula los bloqueos de fila concurrentes de PostgreSQL.

### Verificación local de 15-P-03

- ✅ Tipos y lint de los archivos modificados. Salida: `TypeScript OK` y `ESLint OK`.
- ✅ Compilación de sintaxis del módulo y la prueba nueva. Salida: `Sintaxis Python OK`.
- ✅ Ejecución directa de `list_job_applications` con SQLite en memoria, como administrador con y sin filtro de revisor y como colaborador. Salida: `SQLite OK: 0, 1 y 3 evaluaciones, aislamiento y una consulta por listado`.
- ❌ `python -m pytest -q tests/test_application_review_summary.py tests/test_postulaciones_con_organizacion.py` se detuvo antes de recopilar pruebas. Al importar la ruta de repositorios de proyectos, FastAPI devolvió `AssertionError: Status code 204 must not have a response body`.

---

## Nota de seguridad

El endpoint de creación es el **único sin autenticación** de todo el módulo. Antes de exponer la plataforma públicamente (FASE 2.8/2.9 del deploy) hay que resolver `15-P-05`: sin throttling ni CAPTCHA, la tabla `job_applications` es un vector de inundación trivial.
