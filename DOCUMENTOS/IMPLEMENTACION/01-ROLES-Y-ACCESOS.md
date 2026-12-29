# Implementación — Roles y Accesos

> Basado en: `DOCUMENTOS/01-ROLES-Y-ACCESOS.md`  
> Fecha: Mayo 2026

---

## Checklist de implementación

| # | Regla del documento | Estado | Archivos |
|---|---------------------|--------|----------|
| 1 | Collaborator accede al backoffice `/dashboard` | ✅ | `frontend/.../dashboard-guard.tsx` |
| 2 | Collaborator ve menú reducido (sin Leads, Reportes, Usuarios, Config) | ✅ | `frontend/.../sidebar.tsx` |
| 3 | Dashboard KPI solo visible para admin/super_admin | ✅ | `frontend/.../sidebar.tsx` (adminOnly) |
| 4 | Auditoria solo visible para super_admin en el menú | ✅ | `frontend/.../sidebar.tsx` (isSuperAdmin) |
| 5 | Eliminar usuario: solo super_admin (backend) | ✅ | `backend/.../users/routers/router.py` |
| 6 | Eliminar usuario: botón solo visible para super_admin (frontend) | ✅ | `frontend/.../users/page.tsx` |
| 7 | Cambiar rol: solo super_admin (backend) | ✅ | `backend/.../users/schemas/user.py` + `router.py` |
| 8 | Cambiar rol: selector solo visible para super_admin (frontend) | ✅ | `frontend/.../users/page.tsx` |
| 9 | Cliente redirigido a `/portal` (no `/dashboard`) | ✅ | `frontend/.../dashboard-guard.tsx` |
| 10 | Colaborador redirigido a `/portal` si accede sin auth | ✅ | `frontend/.../dashboard-guard.tsx` |
| 11 | JWT expiry chequeado en el cliente antes de cada request | ✅ | `frontend/.../lib/auth.ts` + `client.ts` + `dashboard-guard.tsx` + `portal-shell.tsx` + `login-form.tsx` |
| 12 | Admin no puede editar super_admin ni a otros admin | ✅ | `backend/.../users/routers/router.py` (guards 403 en `update_user`) |
| 13 | DELETE de usuario requiere tipear el email para confirmar | ✅ | `frontend/.../lib/alerts.ts` (`confirmDeleteStrict`) + `users/page.tsx` |

---

## Matriz aplicada en el sidebar

| Módulo en menú | super_admin | admin | collaborator |
|----------------|:-----------:|:-----:|:------------:|
| Dashboard KPI  | ✅ | ✅ | ❌ (adminOnly) |
| Proyectos      | ✅ | ✅ | ✅ |
| Integraciones  | ✅ | ✅ | ✅ (solo ver) |
| Dispositivos   | ✅ | ✅ | ✅ |
| Revisiones     | ✅ | ✅ | ✅ |
| Tickets        | ✅ | ✅ | ✅ |
| Clientes       | ✅ | ✅ | ✅ (solo ver) |
| Colaboradores  | ✅ | ✅ | ✅ (solo ver) |
| Leads          | ✅ | ✅ | ❌ (adminOnly) |
| Servicios      | ✅ | ✅ | ❌ (adminOnly) |
| Usuarios       | ✅ | ✅ | ❌ (grupo oculto) |
| Postulaciones  | ✅ | ✅ | ❌ (grupo oculto) |
| Reportes       | ✅ | ✅ | ❌ (grupo oculto) |
| Aprobaciones   | ✅ | ✅ | ❌ (grupo oculto) |
| Auditoria      | ✅ | ❌ | ❌ (isSuperAdmin) |
| Configuracion  | ✅ | ✅ | ❌ (grupo oculto) |

---

## Archivos modificados

### Frontend

| Archivo | Cambio |
|---------|--------|
| `frontend/src/components/dashboard/dashboard-guard.tsx` | Agregado `DASHBOARD_ROLES = ["super_admin", "admin", "collaborator"]`; cliente redirige a `/portal`; rol desconocido redirige a `/login`. Chequeo `isTokenExpired()` antes de validar sesión |
| `frontend/src/components/dashboard/sidebar.tsx` | Reestructurado `navGroups` con campo `staffAllowed` por grupo y `adminOnly` por item; `Colaboradores` movido al grupo `commercial` para que collaborators lo vean |
| `frontend/src/components/dashboard/portal-shell.tsx` | Chequeo `isTokenExpired()` antes de cargar el portal del cliente |
| `frontend/src/components/dashboard/login-form.tsx` | Lee `?expired=1` y muestra banner "Tu sesión expiró" |
| `frontend/src/lib/auth.ts` | Helpers `getTokenExpiry()` e `isTokenExpired()` (decodifica payload JWT, compara `exp` contra `Date.now()`) |
| `frontend/src/lib/api/client.ts` | `request()` aborta y redirige a `/login?expired=1` si el token está expirado antes de hacer fetch |
| `frontend/src/lib/alerts.ts` | Nuevo `confirmDeleteStrict({ expected })` con input que requiere tipear el valor exacto |
| `frontend/src/app/(admin)/dashboard/users/page.tsx` | `handleDelete()` usa `confirmDeleteStrict` con `expected = user.email` (doble confirmación) |

### Backend

| Archivo | Cambio |
|---------|--------|
| `backend/app/modules/users/schemas/user.py` | Agregado `role_code: str \| None` a `UserUpdate` |
| `backend/app/modules/users/routers/router.py` | Lógica de cambio de rol: verifica `super_admin` antes de aplicar; busca `Role` por code y actualiza `role_id` + `role_code`. Admin no puede editar a super_admin (403) ni a otros admin (403) — sólo a sí mismo y a roles inferiores |

---

## Pendientes / No implementados

| # | Regla | Razón |
|---|-------|-------|
| ~~01-P-01~~ | ~~Collaborator ve solo revisiones/proyectos asignados~~ | ✅ **Implementado**: revisiones → `reviewer_user_id == current_user.id`; proyectos → join con `ProjectMember.user_id == current_user.id`. También colaboradores solo pueden editar su propio perfil (`403` si no es el dueño). |
| ~~01-P-02~~ | ~~JWT expira en 24h — cliente valida antes de llamar API~~ | ✅ **Implementado**: `isTokenExpired()` decodifica el payload JWT y compara `exp` contra `Date.now()`. Se chequea (1) antes de cada fetch en `client.ts`, (2) al montar `DashboardGuard` y (3) al montar `PortalShell`. Si expiró → `clearSession()` + redirect a `/login?expired=1`; el login muestra banner amarillo "Tu sesión expiró". |
| ~~01-P-03~~ | ~~Admin no puede cambiar rol de otro admin ni del super_admin~~ | ✅ **Implementado**: en `PUT /users/{id}` el backend ahora bloquea con 403 cuando `current_user.role == 'admin'` intenta editar un super_admin, y bloquea con 403 cuando intenta editar a otro admin distinto de sí mismo. Verificado vía pruebas: admin→super_admin=403, admin→other_admin=403, admin→self=200, admin→collaborator=200. |
| ~~01-P-04~~ | ~~`DELETE /users/{id}` con confirmación adicional~~ | ✅ **Implementado**: en frontend ahora se requiere tipear el email exacto del usuario para habilitar el botón "Eliminar definitivamente" (`confirmDeleteStrict`). Backend sigue sólo accesible para `super_admin`. Para producción se puede sumar rate-limit a nivel reverse-proxy. |
| ~~01-P-05~~ | ~~`POST /users/` no restringe qué `role_code` se puede asignar al crear~~ | ✅ **Resuelto 2026-08-09**: `create_user()` ahora rechaza con 403 si `current_user.role != super_admin` y el `role_code` del payload es `super_admin` **o** `admin` (restringido también admin↔admin, por consistencia con `update_user`/`01-P-03`). Altas de `admin`/`super_admin` quedan además marcadas en el audit log (`metadata_json` con `privileged: true`). Verificado en `tests/test_users_security_isolation.py`: admin→super_admin=403, admin→admin=403, admin→collaborator=201, super_admin→super_admin=201. |
| ~~01-P-06~~ | ~~Login con Google~~ | ✅ **Implementado (issue #83, 2026-08-10)**: `POST /auth/google` verifica el ID token que entrega Google Identity Services en el navegador (`google.oauth2.id_token.verify_oauth2_token`, sin intercambio de Authorization Code -- no hace falta `client_secret` ni `redirect_uri`). **Política deliberada: Google solo funciona como método de entrada a una cuenta ya existente** (creada por un admin en el módulo de Usuarios) -- si el email no tiene cuenta, `404` con mensaje explícito, nunca auto-crea. Decidir a qué organización asignar a un desconocido es una decisión de seguridad multi-tenant real; la opción segura es no tomarla sola. `GET /auth/google/config` (público) expone `{enabled, client_id}` para que el frontend decida si muestra el botón -- vacío/deshabilitado por defecto (`GOOGLE_CLIENT_ID` sin configurar), degrada limpio sin romper el login normal. `components/dashboard/google-sign-in-button.tsx` carga el script de Google bajo demanda solo si está habilitado. 8 tests nuevos en `tests/test_auth_google.py` (verificación de token mockeada, sin credenciales reales -- registrar la app en Google Cloud Console es acción humana, fuera de alcance del código). |
| ~~01-P-07~~ | ~~Cada admin ve solo los datos de sus líneas~~ | ✅ **Implementado 2026-12-01**: clasificación (`20261209_01`, #224) y filtro en la sesión (`app/common/filtro_lineas.py`), con una regla por tabla. 43 pruebas, 30 de 30 mutaciones, barrida de las rutas GET sin fugas, PostgreSQL y 31 pantallas. |
| ~~01-P-08~~ | ~~Módulos por persona, con control en el servidor~~ | ✅ **Implementado** (2026-12-01): `user_module_blocks` (migración `20261211_01`), mapa en `app/core/modulos.py`, control en `get_current_user` (403) y pantalla en Configuración → Líneas y accesos, solo super_admin. Con un módulo apagado, los listados de clientes, proyectos, usuarios y servicios dan solo el nombre para poder elegir. No oculta lo que otro módulo incluya (p. ej. los reportes): se apaga aparte. Pruebas: `tests/test_modulos_por_persona.py` |
| ~~01-P-10~~ | ~~Restablecer contraseñas sin conocerlas~~ | ✅ **Implementado** (2026-12-01): enlace de un solo uso que crea el super_admin (24 h, solo el hash en `password_links`, migración `20261212_01`), cambio obligatorio de la contraseña temporal y `token_version`, que cierra las sesiones anteriores al cambiarla. Mínimo 8 caracteres al crear cuentas. Un super_admin no recibe enlace: cambia la suya desde su perfil. Pruebas: `tests/test_enlace_contrasena.py` |
| ~~01-P-11~~ | ~~Las pantallas de cada admin siguen a sus líneas~~ | ✅ **Implementado** (2026-12-01): los módulos de Ninja Sec o Ninja Dev salen del menú, del selector de modo y de la dirección de quien no tiene línea de esa familia, y el servidor rechaza sus escrituras (403). Leer no da error: los datos de clientes ya salen filtrados por línea (01-P-07) y los catálogos comunes (equipos, marcos, guías) no son de ningún cliente. No cambia al colaborador: ve según su trabajo asignado. Pruebas: `tests/test_menu_por_linea.py` |
| ~~01-P-20~~ | ~~Repositorio del proyecto: enlace editable y pedir acceso~~ | ✅ **Hecho** (2026-12-02 UTC, PR #265, commit `e7fa221`): se puede editar el enlace del repositorio. Quien ve el proyecto puede pedir acceso con su usuario de GitHub; un admin marca el pedido como concedido o rechazado. La invitación en GitHub es manual. Migración `20261217_01` (tabla nueva). |
| ~~01-P-19~~ | ~~Evidencias de un proyecto~~ | ✅ **Hecho** (2026-12-01, PR #255, commit `4867e85`, ya en `main`): enlace por paso con su herramienta y, si aplica, su requisito; el cliente solo recibe las que un admin le muestra. Solo https, sin claves en la dirección; con auditoría. Migración `20261215_05` (tabla nueva). Pruebas: `tests/test_evidencias_de_proyecto.py` |
| ~~01-P-18~~ | ~~Plan del proyecto~~ | ✅ **Hecho** (2026-12-01, PR #253): borrador, aprobado y revisiones que conservan el avance; responsable, fecha, bloqueo, evidencia al cerrar y siguiente acción. Con plan aprobado, la fase sale del plan. El cliente no lo ve. Migración `20261215_04` (tablas nuevas). Pruebas: `tests/test_plan_de_proyecto.py` |
| ~~01-P-17~~ | ~~Procedimientos versionados~~ | ✅ **Hecho** (2026-12-01, PR #251): borrador, publicada y retirada; publicada no cambia. Se traen del catálogo. Migración `20261215_03` (tablas nuevas). Pruebas: `tests/test_plantillas_de_flujo.py` |
| ~~01-P-16~~ | ~~Requisito con prueba de aceptación~~ | ✅ **Hecho** (2026-12-01, PR #248): cada caso dice qué requisitos comprueba y el equipo ve cuáles no tienen prueba. Enlace por código, que se conserva entre versiones. Migración `20261215_02` (tabla nueva). Pruebas: `tests/test_requisitos_de_un_caso.py` |
| ~~01-P-15~~ | ~~Repositorios de un proyecto~~ | ✅ **Hecho** (2026-12-01, PR #247): pestaña Repositorios; los ve el equipo asignado, los cambian los admins, el cliente no. Solo https, sin claves en la dirección; con auditoría. Migración `20261215_01` (tabla nueva). Pruebas: `tests/test_repositorios_de_proyecto.py` |
| ~~01-P-14~~ | ~~Ideas de proyecto~~ | ✅ **Hecho** (2026-12-01, PR #245): ficha con línea, servicio, problema, tecnologías sugeridas y prompt para copiar; se convierte una sola vez en proyecto, con auditoría. Solo admins y por línea. Migración `20261214_01` (tabla nueva). Pruebas: `tests/test_ideas_de_proyecto.py` |
| ~~01-P-13~~ | ~~Posibles clientes y tickets por línea en las pantallas~~ | ✅ **Implementado** (2026-12-01): el posible cliente que crea un admin desde el panel es de su organización y de su línea (antes entraba como anónimo, sin línea, y dejaba de verlo). Posibles clientes, tickets e inicio muestran la línea y siguen el modo del panel. El formulario público no cambia. Después, también en solicitudes, órdenes y solicitudes de servicio. Pruebas: `tests/test_comercial_por_linea.py` |
| ~~01-P-12~~ | ~~Ver un proyecto por estar asignado~~ | ✅ **Implementado** (2026-12-01): un admin asignado a un proyecto lo ve y lo edita aunque sea de otra línea. No ve su cliente ni sus otros proyectos, ni gestiona el equipo, asigna cliente o elimina (403). Quitar a alguien del equipo le retira el acceso; ambas cosas se auditan. Un proyecto con datos no se elimina (409). El modo del panel sigue a la línea del proyecto, no a su área. Pruebas: `tests/test_proyecto_asignado.py` |
| ~~01-P-09~~ | ~~Línea en las postulaciones~~ | ✅ **Implementado** (2026-12-01): `job_applications.line_id` (migración `20261213_01`); la clasifica el super_admin, la ve y la acepta el admin de esa línea, y el colaborador contratado queda en ella. Sin línea, solo quien lo ve todo. Un admin limitado solo asigna revisores que ve, y sin líneas no crea cuentas (403). Pruebas: `tests/test_postulaciones_por_linea.py` |

---

## Cómo se aplica el patrón en otros documentos

Este archivo sirve de plantilla. Para cada `.md` en `DOCUMENTOS/`:

1. Leer el documento origen
2. Identificar las reglas implementables (backend, frontend, config)
3. Implementar los cambios
4. Crear `IMPLEMENTACION/XX-NOMBRE.md` con:
   - Checklist ✅/❌/⚠️
   - Tabla de archivos modificados
   - Sección de pendientes con razón

### 01-P-14 · Revisión de interacción del 2026-12-10

Frontend Design: el selector incorpora una etiqueta visible y se conserva EmptyState. UI UX Pro Max: el vacío filtrado permite volver a todos los estados si hay ideas en el modo actual. Web Design Guidelines y Emil: Enter restablece el filtro y devuelve inmediatamente el foco al selector. Antes, solo se mostraba la explicación. La carga se anuncia con role=status.

La comparación se hizo en Chromium con respuestas sintéticas, antes y después, a 390 y 1440 px en claro y oscuro. En cada combinación se abrió el formulario nuevo y el de edición, Escape devolvió el foco tras editar, cancelar la confirmación de borrado evitó la mutación y se comprobó el filtro. El backend desechable A/B quedó reservado al responsable de QA.

```text
PASS ideas 390 light después crear, editar, Escape, cancelar borrado y filtros
PASS ideas 390 dark después crear, editar, Escape, cancelar borrado y filtros
PASS ideas 1440 light después crear, editar, Escape, cancelar borrado y filtros
PASS ideas 1440 dark después crear, editar, Escape, cancelar borrado y filtros
```

Pasaron el build (65/65 páginas) y ESLint focalizado (código 0). La prueba con servicios simulados cubre presentación e interacción; la persistencia de altas, edición y borrado en el lote real corresponde a la prueba independiente de QA. Impeccable no estaba disponible; se usó la guía de interfaz y la inspección de capturas para la crítica.


## 01-P-06 · Seguimiento del ingreso con Google

El primer botón y la API ya existían. Esta revisión agrega una asociación única por identidad de Google, control de cuentas inactivas o con alta incompleta, límite de intentos y auditoría. Si falla el proveedor, el formulario ofrece reintentar o usar contraseña. El [procedimiento de activación](../ARQUITECTURA/ACCESO-GOOGLE.md) distingue pruebas locales y aceptación con Google.

| Comprobación en esta rama | Resultado |
| --- | --- |
| Backend de acceso, perfil, recuperación y baja en SQLite temporal | Pasó. `101 passed, 4 warnings in 134.54s (0:02:14)`. Incluye 20 pruebas de Google con verificación simulada y los cinco roles. |
| Frontend | Pasó. `tests 431`, `pass 431`, `fail 0`. Compilación de Next.js completada y ESLint sin avisos en los componentes modificados. |
| Chromium con proveedor y API simulados en `qa/e2e/publico/google.spec.ts` | Pasó. `2 passed (3.9s)`. Opción apagada, caída, reintento, rechazo y redirección. |
| Chromium con Next.js, FastAPI y SQLite temporales. Solo se simuló el proveedor | Pasó. `google /portal client errores HTTP []` y `password /portal client errores HTTP []`. Un evento de Google. `DB temporal retirada: True`. |
| SQL para PostgreSQL | Pasó la generación sin conexión. `Running upgrade 20261222_13 -> 20261222_14`. La aplicación efectiva corresponde a la prueba con PostgreSQL. |
| Consentimiento y firma de Google con cliente OAuth de QA | Pasó en entorno local aislado. Un evento `user.google_login`, seis consultas de cliente permitidas y cinco internas denegadas. Se cerró la sesión y se retiró la base temporal. |

### 01-P-06 · Información pública antes de iniciar sesión

La portada y el ingreso enlazan [Privacidad](/PY-MK/frontend/src/app/(public)/privacidad/page.tsx) y [Condiciones de uso](/PY-MK/frontend/src/app/(public)/condiciones/page.tsx). Las dos rutas se sirven sin sesión. El aviso distingue los datos de la credencial de Google, el vínculo guardado, la auditoría y la sesión del navegador. La activación del cliente OAuth y el ingreso real en producción se verifican por separado del renderizado.

| Control local | Resultado |
| --- | --- |
| Pruebas anteriores de frontend | Pasó. `tests 431`, `pass 431`, `fail 0`. |
| `node --test tests/public-access-notices.mjs` | Pasó. `tests 4`, `pass 4`, `fail 0`. Páginas, metadatos y enlaces en pie y formulario. |
| ESLint de la prueba nueva | Pasó sin avisos. |

### Acceso · Carga inicial de la página

El HTML inicial deshabilita las credenciales y el envío hasta que React conecta el formulario. El método nativo de respaldo es POST y se muestra una indicación si JavaScript está desactivado.

| Verificación | Estado | Evidencia |
| --- | --- | --- |
| Render inicial y avisos de acceso | Pasó | `tests/public-access-notices.mjs` con 5 pruebas aprobadas. ESLint y TypeScript con salida 0 |
| Chrome local | Pasó | Sin JavaScript los tres controles permanecen deshabilitados. Con JavaScript el colaborador accede a Mi trabajo |
| Producción | No se ejecutó | Cambio separado en borrador |
