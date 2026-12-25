# CLAUDE.md

Guía para Claude Code al trabajar en este repositorio.

---

## Ninja Tech

Plataforma de operaciones, gestión de proyectos y portal de clientes y aliados con dos líneas de negocio, Ninja Sec y Ninja Dev. Las pruebas de telemetría simulada no validan una conexión real con equipos. Antes de elegir trabajo, consultar [prioridades](../DOCUMENTOS/ROADMAP.md) y [avance por módulo](../DOCUMENTOS/IMPLEMENTACION/00-BACKLOG-GLOBAL.md).

**Origen:** consultoría inicial pensada para que estudiantes UPeU de Desarrollo, Infraestructura y Ciberseguridad practiquen y entreguen valor real a SMEs peruanas.

---

## 🚀 Cómo correr el proyecto

Todo el desarrollo local pasa por Docker Compose en `infra/`:

```powershell
# Desde la raíz del repo:
cd PY-MK/infra
docker compose -p ninjasec up -d --build           # levantar todo
docker compose -p ninjasec up -d --build backend   # rebuild sólo backend
docker compose -p ninjasec up -d --build frontend  # rebuild sólo frontend
docker compose -p ninjasec down                    # detener (mantiene volumen Postgres)
docker compose -p ninjasec down -v                 # destructivo — borra DB
```

> **El `-p ninjasec` no es opcional.** Es lo que usa `PY-MK/up.ps1`, y sin él
> Compose deriva el nombre del proyecto de la carpeta (`infra`) y crea un
> stack paralelo con volúmenes vacíos: los contenedores chocan por nombre y
> parece que la base de datos se perdió, cuando lo que pasa es que estás
> mirando otra. El `docker-compose.yml` no lleva clave `name:`, así que el
> nombre tiene que ir en el comando.

**Puertos:**
- Frontend (Next.js): http://localhost:3018
- Backend (FastAPI Swagger): http://localhost:8024/docs
- PostgreSQL: `localhost:5433` (externo) / `5432` (interno Docker)

API base: `http://localhost:8024/api/v1` (en producción Next.js hace proxy desde `/api/v1/*`)

### Credenciales seed

> ⚠️ **Solo para desarrollo local.** Estas claves estan escritas en
> `backend/app/db/seed.py` y este repositorio va a ser publico, asi que hay
> que darlas por conocidas por cualquiera.
>
> En produccion no se pueden usar: desde el PR #140, `seed_initial_data()`
> **se niega a correr** si `APP_ENV=production` y no hay `SEED_PASSWORD`.
> Nunca levantes nada accesible desde fuera sin poner esa variable.

| Rol | Email |
|---|---|
| super_admin | `admin@ninjasec.local` |
| admin | `ops@ninjasec.local` |
| collaborator (seed-original) | `collab@ninjasec.local` |
| client | `client@ninjasec.local` |
| collaborators nuevos (12) | `andrea.castillo@ninjasec.local`, `bryan.huaman@ninjasec.local`, `joel.cardenas@ninjasec.local`, etc. |

Las contraseñas locales están en `app/db/seed.py`; con `SEED_PASSWORD` puesta, manda esa. No se copian a la documentación.

---

## 🤖 MCP Servers — usar proactivamente

- **Context7** → docs actualizadas de FastAPI, Next.js 16, React 19, SQLAlchemy 2.0, Pydantic v2, TanStack Query, Alembic, Tailwind 3. Trigger: añadir `use context7` en prompts de librerías.
- **GitHub** → PRs, issues, commits, releases.
- **Playwright** → testing manual de flows. Decir explícitamente "playwright mcp". Frontend en `http://localhost:3018`, Swagger en `http://localhost:8024/docs`.
- **PostgreSQL (`postgres-ninjasec`)** → query directo a la DB para debug. **NUNCA** DELETE/DROP sin confirmación explícita del usuario.
- **Sequential Thinking** → planificación de módulos nuevos, migraciones Alembic.
- **Memory** → ya hay archivos en `~/.claude/projects/C--Users-markp/memory/`.
- **Firecrawl + Brave** → buscar CVE, docs de pfSense/FortiGate.
- **Filesystem** → acceso a archivos del proyecto.
- **DrawIO** → para diagramas y referencias de arquitectura.

---

## 🏗️ Arquitectura

### Backend — `backend/app/` (Modular monolith en Python 3.12 / FastAPI)

```
backend/app/
├── main.py              # init FastAPI, CORS, lifespan (auto-create tables + seed)
├── api/router.py        # router central — registra todos los módulos
├── core/                # config (pydantic-settings), JWT, security, exceptions
├── db/
│   ├── models/          # 40+ modelos SQLAlchemy 2.0 organizados por dominio
│   ├── session.py       # engine + SessionLocal
│   ├── seed.py          # seed dev base
│   └── migrations/      # Alembic
├── common/
│   ├── deps/            # auth (CurrentUser, require_roles, get_current_user) + database
│   └── schemas/         # ORMModel base (Pydantic v2 con from_attributes=True)
└── modules/             # módulos de dominio
    └── [module]/
        ├── routers/    # APIRouter + handlers
        ├── schemas/    # Pydantic request/response
        └── services/   # lógica de negocio
```

**Módulos activos:** `auth`, `organizations`, `users`, `clients` (incluye sedes, contactos y servicios contratados: rutas `/client-sites`, `/client-contacts` y `/client-services`), `collaborators`, `devices`, `catalogs`, `skills`, `certifications`, `projects`, `services`, `leads`, `recruitment` (job_applications), `integrations`, `collection`, `reports`, `docs`, `audit`, `support_tickets`, `security_reviews`, `dashboard`, `alerts`.

Para agregar un módulo nuevo: crear carpeta en `modules/`, implementar routers/schemas/services, registrar el router en `api/router.py`.

### Frontend — `frontend/src/` (Next.js 16 App Router + React 19)

```
src/
├── app/
│   ├── (public)/    # marketing, login, contacto
│   ├── (admin)/dashboard/    # backoffice (super_admin, admin, collaborator)
│   └── (portal)/portal/      # portal de clientes y aliados
├── components/
│   ├── dashboard/   # shell, sidebar, portal-shell, dashboard-shell, dashboard-widgets
│   ├── forms/       # client-form, user-form, project-form, collaborator-form
│   ├── public/      # marketing (lead-form, hero, etc.)
│   └── ui/          # Modal genérico
├── features/        # solo README, sin código
├── lib/
│   ├── api/         # cliente HTTP modular (un archivo por dominio)
│   ├── alerts.ts    # SweetAlert2 wrappers (confirmDelete, confirmDeleteStrict, etc.)
│   ├── auth.ts      # Usuario y caducidad de la sesión (el token va en cookie)
│   ├── query-keys.ts # QK.* — clave estable por endpoint
│   └── validation.ts # Zod schemas
```

**State:** TanStack React Query para server state. **Forms:** React Hook Form + Zod.
**Iconos:** Lucide React. **CSS:** Tailwind 3 + globals.css con sistema de tokens (`--primary`, `--success`, etc.) y soporte tema claro/oscuro.

---

## 🔧 Decisiones técnicas importantes (no obvias)

### 1. **Next.js proxy con trailing slash explícito**
`frontend/next.config.ts` tiene **dos** rewrites — uno con slash al final, otro sin él — porque Next.js stripeaba el slash de la URL y FastAPI luego redirigía a `http://backend:8024/...` (DNS interno) generando un loop infinito en el browser. Setting `skipTrailingSlashRedirect: true` también activado.

```ts
async rewrites() {
  return [
    { source: "/api/v1/:path*/", destination: `${BACKEND_URL}/api/v1/:path*/` },
    { source: "/api/v1/:path*",  destination: `${BACKEND_URL}/api/v1/:path*` },
  ];
}
```

**NO QUITAR** estas configuraciones — son el fix de un bug que rompía todos los módulos.

### 2. **API base URL relativa**
`NEXT_PUBLIC_API_URL: /api/v1` (build arg en `infra/docker-compose.yml`). Todas las llamadas usan rutas relativas; Next.js proxy reenvía al backend. Esto permite que la app funcione tras cualquier dominio (Cloudflare tunnel, IP de red, etc.) sin rebuild.

### 3. **JWT expiry chequeado en el cliente**
`lib/auth.ts` tiene `isTokenExpired(token)` que decodifica el payload JWT. Se chequea en (1) `lib/api/client.ts` antes de cada fetch, (2) `dashboard-guard.tsx` al montar y (3) `portal-shell.tsx` al montar. Si expiró → `clearSession()` + redirect a `/login?expired=1`. El login muestra banner amarillo "Tu sesión expiró".

### 4. **`from __future__ import annotations` en servicios con método `list`**
Varios servicios (`clients`, `devices`, `leads`, `support_tickets`) tienen `def list(self) -> list[X]:`. En Python sin `from __future__ import annotations`, el método sombrea al builtin `list` y rompe los annotations subsiguientes con `TypeError: 'function' object is not subscriptable`. **NO QUITAR** los `from __future__` de esos archivos.

### 5. Estado del dashboard

Consultar `DOCUMENTOS/IMPLEMENTACION/02-MODULO-DASHBOARD.md`. Distinguir una lectura incompleta, un fallo y una consulta sin datos. No mezclar datos de demostración con cifras reales.

### 6. Navegación

La visibilidad y el acceso se documentan en 01, 34 y 37. Un elemento oculto no sustituye una comprobación de permisos en el servidor.

### 7. **Modales SweetAlert2 estilo "pill"**
`lib/alerts.ts` tiene `confirmDelete` (icono rojo X), `confirmApprove` (icono verde ✓), `confirmDeleteStrict` (requiere tipear el email para confirmar — usado en delete de usuarios) y `notifyError/Success/Warning/Info`. CSS en `globals.css` clase `.swal2-confirm-pill` y `.button-pill`. Los confirmation modals deben **siempre** verse con icono grande centrado y botón cápsula.

### 8. Perfiles y capacidades

La API valida rol, alcance de organización, relación con el recurso y capacidades. El equipo usa `super_admin`, `admin` y `collaborator`. El portal distingue `client` y `partner`. Aplicar el alcance específico de cada perfil, incluso si comparten una ruta.

### 9. **Convención de fechas / nombres**
Documentación y comentarios en **español**. Identificadores de código en **inglés**. Fechas absolutas en memoria/notas (nunca "el martes" — siempre `2026-05-21`).

---

## 🔑 Configuración (`.env`)

| Variable | Notas |
|---|---|
| `JWT_SECRET_KEY` | Definida en docker-compose.yml para dev. Cambiar en producción |
| `NEXT_PUBLIC_API_URL` | `/api/v1` — inyectada al build del frontend |
| `DATABASE_URL` | `postgresql+psycopg://postgres:123456@postgres:5432/ninjasec` |
| `CORS_ORIGINS` | Lista explícita en docker-compose.yml — incluye IPs LAN |
| `REDIS_URL` | Opcional (G-06) — backend distribuido del rate limiter. Vacío = limitador en memoria (default) |
| `GOOGLE_CLIENT_ID` | Opcional (issue #83) — login con Google. Vacío = el botón no aparece en el frontend, login normal intacto |

---

## 🗂️ Convenciones de código

### Backend
- Modelos SQLAlchemy con `Mapped[...]` (estilo 2.0)
- Schemas Pydantic v2 heredan de `ORMModel` (en `common/schemas/base.py`) que tiene `from_attributes=True`
- Endpoints siempre validan rol con `require_roles(...)` y filtran por `current_user.organization_id`
- Audit log via `AuditService(db).record(...)` después de mutaciones

### Frontend
- Toda llamada HTTP usa `request<T>` o `requestPublic<T>` de `lib/api/client.ts`
- Query keys centralizadas en `lib/query-keys.ts` (`QK.users()`, `QK.projects()`, etc.)
- Forms con `useForm` + `zodResolver` + schema en `lib/validation.ts`
- Confirmaciones con `confirmDelete()` / `confirmApprove()` — nunca `window.confirm`
- Notificaciones con `notifySuccess()` / `notifyError()` — nunca `alert()`

---

## 🌎 Tech Stack

- **Backend:** Python 3.12, FastAPI, SQLAlchemy 2.0, Alembic, Pydantic v2, PyJWT, psycopg3, openpyxl, ReportLab (PDFs)
- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 3, Framer Motion, Lucide React, TanStack Query 5, React Hook Form, Zod, SweetAlert2
- **Infra:** Docker Compose (`infra/docker-compose.yml`), PostgreSQL 16

---

## Prioridades y reglas permanentes

Usa el [tablero generado](../DOCUMENTOS/IMPLEMENTACION/00-BACKLOG-GLOBAL.md) para localizar el ID pendiente y su evidencia. Tras cerrar una tarea, actualiza la ficha correspondiente y ejecuta `python DOCUMENTOS/actualizar_avance.py` desde la raíz del repositorio.

### Reglas para registros y verificaciones

1. **Verificar es un juicio sobre un contenido concreto.** Si el contenido cambia, la verificación se revoca. Usa `revoke_verification_if_changed()` — no dupliques la lógica.
2. **La vigencia se deriva en lectura, no se mutan estados con un job.** No puede desincronizarse y no necesita tarea programada.
3. **Un registro rechazado no asciende a pendiente** por una edición ni por caducar.
4. **Datos de otra organización devuelven 404, no 403.** No se confirma que existan.
5. **Los catálogos globales (`organization_id = NULL`) se ven pero no se editan** desde una organización.

✅ **G-06 (resuelto 2026-08-10): `app/common/rate_limit.py` ahora soporta un backend Redis** compartido entre workers/replicas, seleccionado automáticamente cuando `REDIS_URL` está configurado y Redis responde al arrancar. Sin `REDIS_URL` (default en dev/CI) sigue usando el limitador en memoria de siempre — mismo comportamiento que antes, cero cambios para el caso sin Redis. Si Redis se cae después de arrancar, el limitador falla abierto (deja pasar) en vez de tumbar el endpoint que protege. Ver el docstring del módulo para el detalle completo.

✅ **Deuda de esquema (resuelta 2026-08-07, issue #2 / G-01, G-02):** Alembic ya es la fuente de verdad del esquema — migración base `20260807_00_esquema_base_completo.py` (generada con `--autogenerate` sobre una base vacía), `create_all()` retirado de `app/main.py`. `app/db/migrate.py` corre `alembic upgrade head` automáticamente al arrancar el contenedor backend (`backend/Dockerfile`), verificado además contra un Postgres real vacío en cada PR que toca el esquema (`tests/test_alembic_bootstrap.py -m integration`). Runbook completo de despliegue en `DOCUMENTOS/FLUJOS/DESPLIEGUE-PRODUCCION.md` (issue #87).

### 🔐 Multi-tenancy — regla permanente

El rol responde *qué puedo hacer*; el `organization_id` responde *sobre qué datos*. **Ambos controles se aplican siempre.**

- Todo modelo nuevo con datos de negocio lleva `organization_id`
- Toda restricción `unique` sobre un modelo multi-tenant se compone con `organization_id`
- Excepciones globales por diseño: `Skill`, `DocType`, `Role`

Detalle en `PLANIFICACION/01-ROLES-Y-ACCESOS.md` § Aislamiento multi-tenant.

### Priorización

Consultar [el orden de trabajo](../DOCUMENTOS/ROADMAP.md). No deducir tareas pendientes de una captura histórica.

### ⚠️ Módulos con puerta de seguridad

`28-P3` (NetDoctor por SSH) y `30-P6` (bloqueo automático Wazuh→pfSense) manipulan infraestructura de clientes. **No arrancan** sin credenciales cifradas, lista blanca de comandos, registro por comando, reversión inmediata y autorización escrita del cliente. Si no se garantizan, 28 se queda en P2 y 30 en P5 — ambos siguen aportando casi todo su valor.

---

## 🧪 Comandos útiles

```bash
# Type-check frontend
cd frontend && npx tsc --noEmit 2>&1 | grep -v "^\.next/" | grep -v "Cannot find module '"

# Ejecutar seed manual desde container
docker cp backend/seed_demo.py ninjasec-backend:/app/seed_demo.py
docker exec ninjasec-backend bash -c "python /app/seed_demo.py"

# Ver logs en vivo
docker logs ninjasec-backend -f
docker logs ninjasec-frontend -f

# Conectar a Postgres
docker exec -it ninjasec-postgres psql -U postgres -d ninjasec

# Smoke test de todas las rutas del dashboard
for p in /dashboard /dashboard/projects /dashboard/integrations /dashboard/devices /dashboard/security-reviews /dashboard/support-tickets /dashboard/clients /dashboard/collaborators /dashboard/leads /dashboard/services /dashboard/users /dashboard/applications /dashboard/audit /dashboard/reports; do
  code=$(curl -s -o /dev/null -w "%{http_code}" "http://localhost:3018$p"); echo "$p -> $code"
done
```

---

## 🚨 Seguridad y conducta

- Ninja Tech es una **plataforma de seguridad** — extra cuidado con endpoints de auth, sesiones, validación de roles
- **JWT tokens** deben validarse en todas las rutas protegidas (backend hace esto via `Depends(require_roles)`)
- **Nunca** loguear passwords, tokens ni datos sensibles
- **CORS** debe ser lista explícita en producción
- **Confirmaciones destructivas** siempre con `confirmDeleteStrict` (escribir email del usuario) o `confirmDelete` con texto descriptivo
- **Audit log** después de toda operación crítica vía `AuditService(db).record(...)`

---

## Documentación vigente

Desde la raíz del repositorio, abre [DOCUMENTOS](../DOCUMENTOS/README.md). En `PLANIFICACION` se definen requisitos y en `IMPLEMENTACION` se conservan pruebas y cierres. Cada ficha numerada tiene su par del mismo nombre. Los planes antiguos se retiraron y solo quedan en el historial de Git.

## 🎓 Convenciones de lenguaje

- **Documentación, comentarios, mensajes de UI:** español
- **Identificadores de código (variables, funciones, archivos):** inglés
- **Commits:** breve en español ("agregar export PDF de revisión")
- **PRs:** título corto, body con summary + test plan
