# Decisiones de Arquitectura (ADRs) — Ninja Tech

> Architecture Decision Records: registro de decisiones técnicas importantes,  
> el contexto en que se tomaron y sus consecuencias.

---

## ADR-001: Monolito modular → preparado para microservicios

**Fecha:** Diseño inicial v0.1  
**Estado:** Activo

### Decisión
Implementar el backend como un **monolito modular** donde cada feature vive en `modules/[nombre]/` con routers, schemas y services propios. Un módulo puede usar los servicios y archivos públicos de otro, pero no su router ni sus nombres privados. Lo comprueba `test_dependencias_entre_modulos.py`.

### Contexto
El equipo es pequeño (MVP). Microservicios prematuros añaden overhead de infraestructura sin beneficio real en esta etapa. Pero se quiere evitar el "big ball of mud".

### Consecuencias
- ✅ Deploy simple (un contenedor Docker)
- ✅ Desarrollo rápido, sin overhead de comunicación entre servicios  
- ✅ Migración futura a microservicios posible: cada módulo ya es autocontenido
- ⚠️ Requiere disciplina para no crear dependencias cruzadas entre módulos
- ❌ Escalado horizontal limitado (todo o nada)

---

## ADR-002: JWT en localStorage vs httpOnly cookies

**Fecha:** v0.1  
**Estado:** Sustituido por ADR-011

### Decisión
Los tokens JWT se almacenan en `localStorage` en el cliente.

### Contexto
Implementación más simple. El equipo priorizó velocidad de desarrollo en MVP. Las httpOnly cookies requieren configuración de CORS más estricta y coordinación backend/frontend.

### Consecuencias
- ✅ Implementación simple y directa
- ✅ Funciona con la arquitectura SPA actual
- ❌ **Riesgo XSS**: cualquier script inyectado puede leer el token
- ❌ No funciona con SSR en Next.js sin workarounds

---

## ADR-003: TanStack Query para estado de servidor

**Fecha:** v0.2  
**Estado:** Activo

### Decisión
Usar **TanStack Query v5** para todo el estado que proviene del servidor. No usar Redux, Zustand u otros stores para datos de API.

### Contexto
El estado de servidor (datos de API) tiene ciclo de vida diferente al estado UI local. TanStack Query maneja cache, invalidación, refetch y loading states de forma declarativa.

### Consecuencias
- ✅ Cache automático y invalidación por query key
- ✅ Loading/error states out of the box
- ✅ Deduplicación de requests automática
- ⚠️ Requiere disciplina con las query keys (resuelto con `QK` constants)
- ❌ Mayor curva de aprendizaje vs useEffect simple

---

## ADR-004: PostgreSQL 16 como única base de datos

> Excepción: Redis es opcional y solo comparte el límite de intentos entre procesos (`REDIS_URL`). Sin él, el límite vive en memoria.

**Fecha:** v0.1  
**Estado:** Activo

### Decisión
Usar únicamente PostgreSQL para los datos. No añadir Elasticsearch ni otros almacenes en el MVP.

### Contexto
La complejidad de múltiples stores (cache, search, queue) no se justifica en MVP con pocos clientes. PostgreSQL puede manejar los volúmenes actuales con índices adecuados.

### Consecuencias
- ✅ Un solo sistema que operar y monitorear
- ✅ Transacciones ACID para toda la lógica de negocio
- ✅ JSONB para datos semi-estructurados (config_json, skills_json)
- ❌ Sin cache de sessión distribuido (se mitiga con JWT stateless)
- ❌ Sin full-text search avanzado (suficiente con `ILIKE` para el MVP)

---

## ADR-005: FastAPI + SQLAlchemy 2.0 + Pydantic v2

**Fecha:** v0.1  
**Estado:** Activo

### Decisión
Stack backend: FastAPI (routing + validación), SQLAlchemy 2.0 (ORM), Pydantic v2 (schemas).

### Contexto
FastAPI ofrece validación automática con Pydantic, documentación OpenAPI generada y soporte async nativo. SQLAlchemy 2.0 con `mapped_column()` es más type-safe que 1.x.

### Consecuencias
- ✅ Documentación Swagger generada automáticamente en `/docs`
- ✅ Validación de request/response con tipos Python
- ✅ ORM moderno con type hints nativos
- ⚠️ Pydantic v2 tiene breaking changes vs v1 (ya migrado)
- ⚠️ Async SQLAlchemy requiere cuidado con sesiones

---

## ADR-006: Next.js 16 App Router + componentes "use client"

**Fecha:** v0.2  
**Estado:** Activo

### Decisión
Usar Next.js 16 App Router. La mayoría de páginas del dashboard son `"use client"` porque la sesión se comprueba en el navegador.

### Contexto
Los guards del panel y del portal validan la sesión en el navegador y los datos llegan con TanStack Query. Por eso las páginas del dashboard son client components. Las páginas públicas (marketing) usan RSC.

### Consecuencias
- ✅ Next.js App Router para routing y estructura
- ✅ RSC para páginas públicas (SEO, velocidad)
- ⚠️ Dashboard no usa SSR → primeros renders con datos vacíos
- ⚠️ Con la sesión en cookie (ADR-011) estas páginas podrían ser RSC; no se ha hecho

---

## ADR-007: CSS custom con design system propio (no Tailwind puro)

**Fecha:** v0.2  
**Estado:** Activo

### Decisión
Usar un sistema de diseño basado en **CSS variables** (`--primary`, `--bg`, `--panel`, etc.) con clases utilitarias propias (`.card`, `.badge`, `.button-primary`) en lugar de Tailwind utilities directamente en JSX.

### Contexto
Las páginas del dashboard tienen un diseño cohesivo con tema oscuro/claro. Un sistema de variables CSS permite cambiar el tema globalmente sin tocar el HTML. Tailwind genera clases en el JSX que dificultan la lectura.

### Consecuencias
- ✅ Tema oscuro/claro con un solo `data-theme="light"` en el root
- ✅ JSX más limpio (clases semánticas vs `bg-blue-500 text-white rounded-lg`)
- ✅ Design system documentado en `globals.css`
- ⚠️ No se aprovecha el purge automático de Tailwind tanto como podría
- ⚠️ Nuevos devs deben aprender las clases del sistema propio

---

## ADR-008: Docker Compose para desarrollo local

**Fecha:** v0.1  
**Estado:** Activo

### Decisión
Todo el desarrollo local corre en Docker Compose: PostgreSQL, FastAPI (backend), Next.js (frontend en producción build).

### Consecuencias
- ✅ Entorno reproducible para cualquier dev
- ✅ Sin instalación de Python/Node en el host
- ❌ El frontend corre en modo producción (no hot reload)
- ❌ Cada cambio de frontend requiere rebuild del container (~2-3 min)

### Mitigación
Para desarrollo activo de frontend, considerar correr `npm run dev` fuera de Docker mientras el backend y DB siguen en Docker.

---

## ADR-011: la sesión del navegador va en una cookie httpOnly

**Fecha:** 25/12/2026  
**Estado:** Activo. Sustituye a ADR-002

### Decisión
El servidor entrega el token en una cookie `HttpOnly`, `SameSite=Strict` y, en producción, `Secure` con prefijo `__Host-`. El navegador solo guarda el usuario y la hora a la que caduca la sesión. `Authorization: Bearer` sigue valiendo para integraciones y tiene prioridad.

### Contexto
En `localStorage`, un script inyectado podía llevarse el token y usarlo desde fuera. La web y la API comparten dominio en producción, así que la cookie no necesita cambios de proxy.

### Reglas
- **La cookie sola no autentica.** HTTP exige la cabecera `X-Sesion-Web: 1`, en lectura y en escritura. Otra web no puede ponerla sin pasar por CORS, que solo admite `CORS_ORIGINS`.
- **El WebSocket comprueba `Origin`**, porque el navegador no permite cabeceras propias al abrirlo. Primer mensaje: `{"type": "auth"}`.
- **Ponen la cookie** entrar, entrar con Google y cambiar la contraseña. **La borra** cerrar sesión, que además anula el token (`revoked_sessions`).
- Todo vive en `backend/app/common/sesion_cookie.py` y, en la web, en `lib/auth.ts` y `lib/api/client.ts`.

### Consecuencias
- ✅ Un script inyectado no encuentra guardado un token que llevarse
- ⚠️ Mientras la página está abierta, ese script aún podría pedir cosas en nombre de la persona. La CSP sigue haciendo falta
- ⚠️ Las respuestas de entrar y de cambiar la contraseña conservan `access_token`: lo usan las integraciones
- ⚠️ En desarrollo, la página y la API deben usar el mismo host: `localhost` y `127.0.0.1` no comparten la cookie
- ⚠️ Con `IS_PRODUCTION=true` hace falta HTTPS; sin él, el navegador descarta la cookie
- ⚠️ Al publicarlo, quien tuviera la sesión abierta vuelve a entrar una vez

---

## Registro de decisiones pendientes

Ninguna.
