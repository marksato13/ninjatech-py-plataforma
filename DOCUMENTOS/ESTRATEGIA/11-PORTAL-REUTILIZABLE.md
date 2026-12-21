# Qué del portal se puede reutilizar

> Creado el **2026-12-20** para la tarea **T-30** de la lista maestra.
> Prepara **T-32**: sacar el esqueleto del portal como plantilla para
> `ninjatech-forja`. Este documento no cambia código.

## Para qué sirve

py-00 resolvió problemas que cualquier proyecto nuevo de Ninja Tech vuelve
a tener: entrar con usuario y rol, separar los datos de cada organización,
dejar rastro de cada cambio, desplegar solo desde `main` y bloquear un PR que
rompa algo. Rehacerlo cada vez cuesta semanas y deja huecos de seguridad.

La pregunta de T-30 es qué parte de eso se puede llevar tal cual a otro
proyecto y qué parte es propia del negocio de NinjaSec.

## Cómo se midió

No se juzgó por el nombre de la carpeta. Para cada archivo candidato se
listaron sus `import` de `app.modules` y `app.db.models` (backend) y de
`@/lib` y `@/components` (frontend). Un archivo sin importaciones del dominio
se puede copiar; uno que importa clientes, proyectos o líneas de negocio
necesita un corte antes. Medido sobre `develop` el 2026-12-20, después del
#505.

## Las tres categorías

| Categoría | Qué significa | Esfuerzo para la plantilla |
| --- | --- | --- |
| **A. Tal cual** | No importa nada del dominio | Copiar y renombrar |
| **B. Con un corte** | Sirve, pero arrastra uno o dos modelos de NinjaSec | Quitar esa dependencia o dejarla como punto de extensión |
| **C. Se queda** | Es el negocio de NinjaSec | No va a la plantilla; como mucho, el patrón |

## Backend

| Pieza | Dónde | Cat. | Nota |
| --- | --- | --- | --- |
| Contraseñas y JWT | `app/core/security.py` | A | Hash, verificación y token con caducidad. Sin dependencias del dominio |
| Configuración por entorno | `app/core/config.py` | A | Quitar las claves propias (GitHub de proyectos, conectores) |
| Errores uniformes | `app/core/error_handlers.py`, `exceptions.py` | A | |
| Cápsulas activables | `app/core/features.py` | A | El interruptor por módulo de [10-MODULOS-ACTIVABLES](10-MODULOS-ACTIVABLES.md). La lista de cápsulas cambia por proyecto |
| Límite de peticiones | `app/common/rate_limit.py` | A | 231 líneas, sin dominio |
| Archivos subidos | `app/common/storage.py` | A | |
| Correo saliente | `app/common/email.py` | A | |
| Hora local | `app/core/time_utils.py` | A | |
| Sesión y arranque de la base | `app/db/base.py`, `session.py`, `migrate.py` | A | `migrate.py` corre `alembic upgrade head` al arrancar |
| Registro de auditoría | `modules/audit` (`AuditService`, 30 líneas) | A | Solo depende de `AuditLog` |
| Usuario actual y roles | `app/common/deps/auth.py` (`require_roles`) | A | Depende de `User`, `RoleCode` y `CurrentUser`, que van juntos en la plantilla |
| Entrar, recuperar y fijar clave | `modules/auth` | B | Depende de `UserLine` y `CollaboratorProfile`. Hay que cortar esas dos referencias |
| Usuarios y organizaciones | `modules/users`, `modules/organizations` | B | `users` arrastra `UserModuleBlock` y las líneas de negocio |
| Accesos por persona | `app/common/accesos.py`, `modulos_persona.py` | B | El mecanismo sirve; la lista de módulos es de NinjaSec |
| Aislamiento por organización | `app/common/filtro_lineas.py`, `alcance.py` | C, patrón A | Las reglas nombran tablas de NinjaSec. Lo reutilizable es la idea: **cada tabla en exactamente un grupo, y una prueba que falla si falta alguna** |
| Vaciar para empezar de cero | `app/db/empezar_de_cero.py` | C, patrón A | Igual: la prueba que obliga a clasificar cada tabla nueva |
| Módulos de negocio | `clients`, `risks`, `audits`, `compliance`, `device_catalog` y los demás | C | |

## Frontend

| Pieza | Dónde | Cat. | Nota |
| --- | --- | --- | --- |
| Cliente de la API | `src/lib/api/client.ts` | A | 116 líneas. Maneja la sesión caducada |
| Sesión caducada | `src/lib/session-expired.ts` | A | |
| Alertas | `src/lib/alerts.ts` | A | Envuelve SweetAlert2. Es lo que reemplaza a `alert()` y `window.confirm` |
| Proveedores | `src/components/providers/app-providers.tsx` | A | TanStack Query |
| Componentes base | `src/components/ui/` | A en su mayoría | Sin dominio: `button`, `card`, `modal`, `pagination`, `skeleton`, `empty-state`, `error-vista`, `dropdown-menu`, `markdown-seguro`, `stat-card`, `severity-badge`, `date-label`, `chip-picker`, `scale-picker`, `bulk-action-bar`, `view-mode-toggle`, `accordion`, `grafico-barras`, `icon-container`. **No van:** `service-card`, `user-card`, `report-card`, `marca-icono` (importan la API o datos de NinjaSec) y la mascota |
| Selección en lote | `src/lib/hooks/use-bulk-selection.ts` | A | |
| Sesión en el navegador | `src/lib/auth.ts` | B | Guarda el token en `localStorage`. Ver «Lo que la plantilla debería mejorar» |
| Claves de consulta | `src/lib/query-keys.ts` | C, patrón A | El patrón de un único `QK` sí; las claves son de NinjaSec |
| Resto de `lib/` y pantallas | `src/app/(admin)/…`, `lib/api/*.ts` | C | |

## Infraestructura y calidad

Es la parte que más se reutiliza y la que más tiempo ahorra.

| Pieza | Dónde | Cat. | Nota |
| --- | --- | --- | --- |
| Compose de producción con Caddy | `PY-MK/infra/docker-compose.prod.yml`, `Caddyfile` | A | Cambiar nombres de servicio y dominio |
| Despliegue continuo desde `main` | `PY-MK/infra/actualizar.sh`, `ninjasec-actualizar.service` y `.timer` | A | Desde el #502 está parametrizado (`NINJASEC_PROYECTO`, `COMPOSE_ARCHIVOS`, `SALUD_URL`). En la plantilla conviene quitar el prefijo `NINJASEC_` |
| Staging que sigue `develop` | `docker-compose.staging-publico.yml`, `Caddyfile.staging-publico`, `activar-staging-publico.sh` | A | |
| Respaldos | `PY-MK/infra/respaldos/` | A | |
| CI | `.github/workflows/ci.yml`, `security.yml`, `gitflow.yml` | A | Pruebas, build, Gitleaks, Semgrep, Trivy, contrato OpenAPI, E2E y origen de la rama |
| Reglas propias de Semgrep | `.semgrep/ninjasec.yml` | A | Tres reglas: TLS sin verificar, `shell=True` y `eval` |
| Plantilla de PR | `.github/pull_request_template.md` | A | |
| Reglas para agentes | `AGENTS.md` | B | La mitad es general (ramas, tres estados de verificación, seguridad); la otra mitad es el estado de NinjaSec |
| Matriz de acceso generada | `PY-MK/backend/scripts/matriz_de_acceso.py` | A | Lee las rutas de FastAPI; funciona en cualquier proyecto con `require_roles` |
| Avance del backlog | `DOCUMENTOS/actualizar_avance.py` | A | Si la plantilla adopta el mismo formato de pendientes `NN-P-NN` |
| Contrato OpenAPI | `PY-MK/backend/scripts/exportar_openapi.py` y el job `contrato-api` | A | |

## Lo que la plantilla debería mejorar al copiar

Copiar no obliga a copiar tal cual. Tres cosas que en py-00 cuestan cambiar
porque ya hay datos y usuarios, y que en un proyecto nuevo salen gratis:

1. **El token en una cookie `httpOnly`, no en `localStorage`.** Hoy un
   script inyectado en la página podría leerlo. En py-00 el cambio toca el
   login, el cliente de la API y el E2E; en la plantilla se hace desde el
   primer día.
2. **`organization_id` en un mixin del modelo base**, con la regla de la
   prueba de `filtro_lineas` desde la primera tabla. En py-00 se añadió
   tabla por tabla.
3. **Nombres sin prefijo de marca** en variables de entorno, servicios y
   contenedores, para que el mismo script despliegue cualquier proyecto.

Estas mejoras son para la plantilla. Cambiar py-00 en producción es otra
decisión.

## Cómo seguir con T-32

Propuesta de orden, de lo que más ahorra a lo que más cuesta separar:

1. **Infraestructura y CI** (todo A). Una plantilla que ya despliega,
   respalda y bloquea PRs malos, con un `/health` y nada más.
2. **Núcleo del backend** (A): seguridad, configuración, errores, sesión de
   base, migración al arrancar, auditoría y `require_roles`, con un modelo
   `User` y `Organization` mínimos.
3. **Entrar y recuperar la clave** (B), cortando las líneas de negocio y el
   perfil de colaborador.
4. **Frontend base** (A): cliente de la API, alertas, proveedores, componentes
   de `ui/` y una pantalla de entrada.
5. **Patrones con prueba** (C, patrón A): aislamiento por organización y
   clasificación de tablas, cada uno con su prueba que falla si se olvida.

Cada paso es un PR a `ninjatech-forja` con sus pruebas en verde. py-00 no
cambia por esto: la plantilla se copia, no se comparte como dependencia,
porque compartirla ataría los despliegues de los dos.

### Lo que ya existe en la Forja

Revisado el 2026-12-20. El catálogo de la Forja (`docs/CATALOGO.md`) ordena
las plantillas así: 02 es el **núcleo** (auth, multi-tenant, colas) y 04 es
el **portal del cliente**, que «ya existe a medias dentro de
`ninjasec-platform`: hay que extraerlo». T-32 es esa plantilla 04.

El núcleo ya está en marcha en el PR #1 de la Forja
(`t14-nucleo-servicios`, en borrador): FastAPI con MFA, RLS forzado en
PostgreSQL y bitácora de auditoría. Es una reescritura, no una copia de
py-00, y cubre los pasos 2 y 3 de arriba con un aislamiento más fuerte que
el de py-00 (la base rechaza la fila de otra organización, no solo el
filtro de la consulta).

Por eso los pasos 2 y 3 **no se copian desde py-00**: el portal se
construye encima del núcleo cuando este se fusione. Lo que sí sale de py-00
sin pisar el PR #1 son los pasos 1 y 4: el kit de despliegue y CI, y el
frontend base.

## Lo que este documento no decide

- Si la plantilla vive en `ninjatech-forja` o en un repositorio propio.
  T-32 parte de `ninjatech-forja` porque así lo dice la lista maestra.
- La licencia de la plantilla. py-00 tiene la suya en `LICENSE`.
