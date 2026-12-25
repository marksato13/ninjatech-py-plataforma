# Instrucciones para agentes

Este archivo gobierna todo el repositorio. Para cualquier cambio dentro de
`PY-MK/`, leer además [`PY-MK/CLAUDE.md`](PY-MK/CLAUDE.md) completamente.

## Fuentes de verdad

1. `DOCUMENTOS/PLANIFICACION/NN-*.md`: requisitos del módulo.
2. `DOCUMENTOS/IMPLEMENTACION/NN-*.md`: checklist y evidencia.
3. `DOCUMENTOS/ROADMAP.md`: orden de trabajo.
4. `DOCUMENTOS/IMPLEMENTACION/00-BACKLOG-GLOBAL.md`: inventario.

Los planes antiguos se retiraron el 24/12/2026. Si hace falta uno, está en el historial de Git.

## El plano de control

Está en otro repositorio:
[`ninjaauto-workspace`](https://github.com/marksato13/ninjaauto-workspace),
hermano de esta carpeta en el disco. Dice **cómo se trabaja**: qué motor de
IA y qué modelo le toca a cada tarea, qué agentes existen, cómo se entrega y
dónde termina lo automático.

Las fuentes de arriba dicen **qué se construye**; cuando algo choque, mandan
ellas.

| Para | Lee, en ese repo |
| --- | --- |
| Elegir motor y modelo para una tarea | `10-ENRUTADO/Politica-de-enrutado.md` |
| Saber qué agentes y skills hay | `20-PLANTEL/Agentes.md` |
| Entregar sin romper nada | `30-CICLO/Ciclo-de-vida.md` |
| Saber qué decide el usuario y no un agente | `30-CICLO/Frontera-de-autonomia.md` |
| Ver el trabajo pendiente ya clasificado | `40-TAREAS/Tablero.md` |

Los agentes, comandos `/ns-*` y skills viven allí, en su `.claude/`. Este
repositorio se edita **desde** ese workspace, que lo declara en
`additionalDirectories`.

La excepción son las skills `nt-*`, que están aquí, en `.claude/skills/`. Las usan
las sesiones de Claude Code en la nube, que no ven aquel repositorio. Para una
tarea del [plan de Duet](DOCUMENTOS/DUET/PLAN-MAESTRO.md), se empieza por `nt-tarea`.

**Regla que gobierna el enrutado:** nada que toque `organization_id`,
autenticación, migraciones de Alembic o secretos se delega a otro motor ni a
un modelo más barato. Eso es clase T4 y se queda en el agente principal.
Mark autorizó el 25/12/2026 que las sesiones de Claude Code del plan de Duet también
programen permisos, sesión, organizaciones y migraciones, en un PR propio marcado
«[revisión especial]». Los secretos siguen fuera.

## Los cuatro repositorios

| Repo | Qué hay |
| --- | --- |
| **este**, [`ninjatech-py-plataforma`](https://github.com/marksato13/ninjatech-py-plataforma) | Código, CI y la especificación de desarrollo |
| [`ninjatech-empresa`](https://github.com/marksato13/ninjatech-empresa) | Comercial, clientes, finanzas, legal, marketing. **Privado siempre** |
| [`ninjaauto-workspace`](https://github.com/marksato13/ninjaauto-workspace) | El plano de control |
| `ninjaauto-claude` | Los conectores de Claude Code (Perplexity, Firecrawl, PostHog, Playwright, Composio, Higgsfield) y **cuándo se usan**. Privado |

Separados el 2026-11-23. Si buscas el catálogo de precios o un contrato, no
está aquí: está en `ninjatech-empresa`.

## Flujo obligatorio

1. Trabajar en una rama y worktree propios; nunca directamente en `main`.
2. Antes de editar, identificar el pendiente `NN-P-NN` y sus criterios.
3. Un agente modifica únicamente los archivos asignados a su subtarea.
4. Backend, tests y documentación se separan cuando puedan ejecutarse en
   paralelo sin tocar los mismos archivos.
5. Ejecutar las pruebas proporcionales al cambio y registrar el resultado.
6. Actualizar el checklist de implementación con evidencia verificable.
7. Abrir un Pull Request; el merge requiere autorización humana explícita.

## Reporte de verificación: tres estados, nunca dos

Toda puerta de calidad se reporta como **pasó**, **falló** o **no se ejecutó
(y por qué)**. Nunca se declara en verde algo que no se corrió.

| Estado | Cuándo | Cómo se escribe |
|---|---|---|
| ✅ Pasó | Se ejecutó y terminó bien | Con la salida real pegada, no resumida |
| ❌ Falló | Se ejecutó y terminó mal | Con el error textual |
| ⏭️ No se ejecutó | Faltaba una dependencia, Docker estaba apagado, no aplicaba | **Con el motivo.** Nunca se omite la fila |

"Los tests pasan" sin la salida no es evidencia: es una afirmación. Y una
puerta omitida en silencio se lee como aprobada, que es la forma más común
de que un fallo llegue a `main`.

## Ramas

| Rama | De dónde sale | A dónde vuelve | Para qué |
|---|---|---|---|
| `main` | — | — | Lo desplegado. **Nunca recibe push directo** |
| `develop` | `main` | `main` vía PR | Integración del trabajo en curso |
| `feature/<slug>` | `develop` | `develop` vía PR | Funcionalidad nueva |
| `fix/<slug>` | `develop` | `develop` vía PR | Corrección no urgente |
| `chore/<slug>` · `docs/<slug>` | `develop` | `develop` vía PR | Mantenimiento y documentación |
| `hotfix/<slug>` | **`main`** | `main` **y** `develop` | Solo para fallos críticos en producción |

Una incidencia = una rama = un PR. Antes de crear una rama, comprobar que no
existe ya un PR abierto para lo mismo (`gh pr list --search`).

No hay ramas `release/*` a propósito: existen para congelar una versión
mientras varias personas siguen desarrollando. Con un solo desarrollador
añaden ceremonia sin aportar nada.

**Borrado de ramas:** usar `git cherry` para comprobar que el contenido ya
está integrado. `git diff` da falsos negativos cuando el merge fue squash,
que es el modo que usamos. GitHub borra la rama de trabajo al fusionar el PR.

**Cómo se fusiona en cada rama** (lo imponen las reglas de GitHub, no la
costumbre):

| PR | Método | Por qué |
|---|---|---|
| trabajo → `develop` | *squash* | Un commit por cambio, con el título del PR |
| `develop` → `main` (versión) | *merge commit* | Con squash, `main` tendría commits que `develop` no tiene y cada versión siguiente traería conflictos |
| `hotfix/*` → `main`, y luego `main` → `develop` | *merge commit* | El arreglo llega a producción y vuelve a integración sin duplicarse |

**Publicar una versión:** PR de `develop` a `main` titulado
`release: <resumen>`, con la lista de PR que incluye. Al fusionarlo, el
despliegue continuo lo sube a producción (`PY-MK/infra/actualizar.sh` sigue
`main`). Si trae migraciones de Alembic, antes se toma un respaldo verificado.

La comprobación **GitFlow / origen** (`.github/workflows/gitflow.yml`) rechaza
el PR que llega desde una rama equivocada. La especificación completa, las
reglas de protección y el script que las aplica están en
`ninjaauto-workspace/30-CICLO/Ramas-y-GitFlow.md`.

**Formato de commit:** `tipo(ámbito): descripción en español`. El ámbito es
el módulo (`auth`, `leads`, `catalogs`…) o el área (`config`, `ci`, `deps`).
Si cierra un issue, se añade al final: `feat(auth): login con Google (#83)`.

## Comandos de verificación

Backend:

```bash
cd PY-MK/backend
PYTHONPATH=. pytest -q
```

Frontend:

```bash
cd PY-MK/frontend
npm ci
NEXT_PUBLIC_API_URL=/api/v1 npm run build
```

Secretos:

```bash
gitleaks protect --staged --no-banner --redact
```

## Reglas de seguridad

- Nunca leer, mostrar, registrar ni versionar `.env`, tokens, cookies o claves.
- No usar credenciales seed fuera de entornos locales desechables.
- Toda ruta protegida valida rol y `organization_id`; datos de otro tenant
  devuelven 404 para no confirmar su existencia.
- Toda mutación crítica registra auditoría mediante `AuditService`.
- No ejecutar `DELETE`, `DROP`, `docker compose down -v` ni migraciones sobre
  una base con datos sin autorización y respaldo comprobado.
- No iniciar `28-P3` ni `30-P6` sin cumplir sus puertas de seguridad.
- No activar despliegues, modelos de pago ni servicios públicos por inferencia.

## Convenciones

- Documentación, UI, comentarios y commits: español.
- Identificadores de código: inglés.
- No quitar los dos rewrites de `frontend/next.config.ts`.
- No quitar `from __future__ import annotations` de servicios con `def list`.
- Frontend usa el cliente API, query keys y alertas existentes; nunca `alert()`
  ni `window.confirm`.
- Un pendiente resuelto se tacha con evidencia; nunca se borra del historial.

## Estado conocido

Actualizado el **2026-12-15**.

- **1650 pruebas backend pasan y 1 se omite**, medido el 2026-12-15 en
  `develop` con Python 3.14 (729 el 2026-11-30, 461 el 2026-11-25, 219 el
  2026-11-21). La suite entera tarda **11-18 minutos**; conviene correr
  primero las del módulo que tocas.
- El frontend compila **63 rutas** con Next.js 16.4.6. El build ya **no**
  ejecuta lint: `next lint` desapareció en Next 16 y el script pasó a
  `eslint .`, que hay que invocar aparte.
- **Alembic G-01/G-02 está resuelto** (issue #2, 2026-08-07): existe la
  migración base `20260807_00`, `create_all()` salió de `main.py` y
  `app/db/migrate.py` corre `alembic upgrade head` al arrancar. Ya no
  bloquea el despliegue.
- Deuda de lint: **0 avisos** (`02-P-06`, eran 13 el 2026-11-21). Las reglas
  siguen en `warn` y el CI no admite ningún aviso.
- `23-P1`, UI de topología, ya está hecha: la usa `/dashboard/devices`
  (evidencia en `DOCUMENTOS/IMPLEMENTACION/23-MODULO-TOPOLOGIA.md`).

## Puertas del CI

Qué corre GitHub y qué bloquea. Los workflows reales viven **solo** en
`.github/workflows/` en la raíz del repositorio.

| Job | Comando local equivalente | ¿Bloquea? |
|---|---|---|
| Backend · pytest | `cd PY-MK/backend && PYTHONPATH=. pytest -q` | ✅ Sí |
| Frontend · build | `cd PY-MK/frontend && npm ci && npm run build` | ✅ Sí |
| Frontend · audit | `npm audit --audit-level=critical` | ✅ Sí, solo en críticas |
| Security · Gitleaks | `gitleaks protect --staged --no-banner --redact` | ✅ Sí |
| Security · Semgrep | reglas propias en `.semgrep/ninjasec.yml` | ✅ Sí |
| Security · Trivy fs | escaneo de dependencias, HIGH y CRITICAL | ✅ Sí |
| Frontend · lint (paso del build) | `cd PY-MK/frontend && npx eslint . --max-warnings 0` | ✅ Sí |
| Contrato OpenAPI | compara el esquema contra la base con `oasdiff` | ✅ Sí |
| E2E · Playwright | recorrido completo sobre la app levantada | ✅ Sí |
| GitFlow / origen | la rama sale de donde debe | ✅ Sí |

⚠️ Trivy y el audit de npm escanean **todo el árbol**, no solo lo que
cambiaste: una vulnerabilidad nueva publicada en una dependencia pone en
rojo cualquier rama, aunque tu cambio sea de una línea de documentación.

⚠️ **El contrato trata los diccionarios como un todo.** Un campo declarado
`dict[str, str | int]` describe `additionalProperties`: si lo ensanchas a
`str | int | None` para que *una* clave pueda faltar, `oasdiff` lo lee como
que **todas** pasan a ser anulables y lo bloquea con
`response-property-list-of-types-widened`. Tiene razón: ningún cliente
podría seguir dando por hecho que `name` o `email` son texto. Cuando un
valor sea opcional, **omite la clave** en lugar de mandarla a `null`; el
frontend lee `?? null`, que trata igual la clave ausente. Pasó el
2026-12-15 con `avatar_url` en `LoginResponse.user`.
