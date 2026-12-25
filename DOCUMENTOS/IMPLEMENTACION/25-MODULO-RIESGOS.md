# Implementación — Módulo Gestión de Riesgos

> [Plan y alcance](../PLANIFICACION/25-MODULO-RIESGOS.md) · Creado el 2026-08-05 · Revisado el 2026-12-14 en `5ec0a0f` (33-P-12).

**P1 completa.** El [registro de riesgos](../../PY-MK/backend/app/modules/risks/service.py) y el [mapa de calor](../../PY-MK/frontend/src/app/%28admin%29/dashboard/risks/page.tsx) están integrados. El umbral configurable por cliente permite comparar los puntajes residuales. P2 conserva su alcance cerrado. La segunda vista del riesgo residual figura como mejora en la fila 17.

---

## ✅ P1 — Registro de riesgos

| # | Requisito | Estado | Notas |
|---|-----------|--------|-------|
| 1 | Modelo `RiskAsset` con valoración CIA | ✅ | `app/db/models/risk.py`; FK opcional `device_id` sin duplicar inventario |
| 2 | Modelo `Risk` con cadena causal completa | ✅ | `app/db/models/risk.py`; amenaza/vulnerabilidad descriptivas en P1 (catálogos quedan en P2) |
| 3 | Migración Alembic | ✅ | `20260809_05_risks.py`; `tests/test_risks_migration.py` verifica FK opcional y constraints. En la verificación original, `alembic heads` devolvió `20260809_05 (head)` |
| 4 | Cálculo automático de `inherent_score` | ✅ | Servicio deriva `likelihood × impact`; `tests/test_risks.py` prueba create/update con payload arbitrario y verifica el valor persistido |
| 5 | Cálculo de `business_value` = máx(C,I,A) | ✅ | Recalculado al crear y editar |
| 6 | `GET/POST/PUT /risks` con guard por organización | ✅ | Incluye detalle y DELETE; acceso ajeno responde 404 |
| 7 | Validación: residual ≤ inherente | ✅ | Servicio + constraint DB; `tests/test_risks.py` prueba create y update con respuesta 422 |
| 8 | Umbral de aceptación configurable por cliente | ✅ | Entero de 1 a 25, opcional para clientes existentes. El panel distingue los valores que superan el límite, los que quedan dentro y los datos pendientes. |
| 9 | Página `/dashboard/risks` con tabla filtrable | ✅ | Filtro por cliente; agregado junto con P2 (ver evidencia abajo) — ~~el mapa de calor cumple el rol de "tabla filtrable" visual~~. Desde el 25/12/2026 la pantalla abre con la tabla: filtros por nivel, tratamiento, revisión y cierre ([evidencia](#la-lista-primero--25-de-diciembre-de-2026)) |
| 10 | Alta con selección de activo; edición y borrado de activos | ✅ | Diálogos en `dashboard/risks/` desde el 24/12/2026 (#526). La lista va primero y borrar un activo avisa de cuántos riesgos se van con él |

### Evidencia del umbral por cliente

- La consulta y la edición usan `/risks/clients/{id}/threshold`. El servidor comprueba el alcance del cliente y los permisos de Riesgos. La edición se limita al administrador y al superadministrador.
- La migración `20261222_08` deja sin definir el umbral de los clientes existentes y aplica el rango de 1 a 25. Guardar un cambio registra el valor anterior y el nuevo, sin alterar puntajes, el mapa de calor ni estados de los riesgos.
- En «Todos los clientes» no se aplica un umbral común. Al escoger un cliente, el valor y las comparaciones corresponden solo a esa selección.
- ✅ Backend con datos ficticios. Las pruebas nuevas de API arrojaron `20 passed, 2 warnings in 15.80s`. La regresión de Riesgos, Catálogos, menú y accesos arrojó `56 passed, 7 warnings in 42.37s`. La prueba de migración en SQLite temporal arrojó `2 passed, 2 warnings in 2.71s`.
- ✅ Frontend. Pasaron las 7 pruebas de Node, TypeScript y ESLint. Chromium comprobó el cambio de cliente durante el guardado, la conservación del valor confirmado tras un error y la revocación de acceso. Las pruebas visuales se hicieron con respuestas simuladas, sin solicitudes de red, a 375 y 1260 px.
- ⏭️ No se ejecutó PostgreSQL local. El daemon local no estaba disponible. La migración se valida también contra el PostgreSQL efímero del CI.

## ✅ P2 — Catálogos y mapa de calor

| # | Requisito | Estado | Notas |
|---|-----------|--------|-------|
| 11 | Modelos `Threat` y `Vulnerability` | ✅ | `app/db/models/risk.py`; N:N con `Risk` vía `risk_threats`/`risk_vulnerabilities` (no se copia texto, se referencia la fila del catálogo) |
| 12 | Seed de amenazas ISO 27005 / MAGERIT | ✅ | `seed_risk_catalog()` en `app/db/seed.py`: 10 amenazas globales (deliberada/accidental/ambiental) |
| 13 | Seed de vulnerabilidades comunes | ✅ | 10 vulnerabilidades globales (técnica/organizacional/física) en el mismo seed |
| 14 | Distinción catálogo global vs. propio (`is_global`) | ✅ | `organization_id` nulo = global (visible por todos); `UniqueConstraint(organization_id, code)` permite que una organización defina su propio código sin chocar con el catálogo global |
| 15 | **Mapa de calor 5×5** con riesgos posicionados | ✅ | `GET /risks/heatmap` agrupa por `(likelihood, impact)`; página `/dashboard/risks` lo renderiza como grilla 5×5 |
| 16 | Clic en celda → listado de riesgos | ✅ | Cada celda del mapa muestra las tarjetas de los riesgos que caen ahí, con selects para reubicar (`likelihood`/`impact`) sin recargar la página |
| 17 | Vista inherente vs. residual lado a lado | 🟡 | El mapa muestra el score inherente (celda = `likelihood × impact`); el residual ya se calcula y persiste (P1) pero no tiene una segunda grilla dedicada — queda como mejora futura |
| 18 | Colores por nivel según la escala definida | ✅ | 4 bandas de color (`≥20` rojo, `≥12` naranja, `≥6` amarillo, resto verde) |

### Evidencia verificada (2026-08-09)

- Migración `20260809_08_risk_catalogs.py` (encadenada tras `20260809_07`), verificada con `alembic upgrade head` sobre Postgres 16 limpio.
- Suite completa: **166 tests pasan, 1 skip** (incluye `test_risk_catalogs.py` — 7 casos: reutilización de catálogo sin duplicar texto, aislamiento de catálogo propio entre organizaciones, rechazo de código duplicado en la misma org, actualización de asociaciones, referencia inexistente → 404, las 25 celdas del mapa ocupadas, reubicación de un riesgo entre celdas — y `test_risk_catalogs_migration.py`).
- Smoke test manual end-to-end vía `curl`: login → crear cliente → crear activo → crear riesgo con `threat_ids`/`vulnerability_ids` del catálogo global sembrado → `GET /risks/heatmap?client_id=` refleja la celda ocupada → `PUT /risks/{id}/associations` reemplaza amenazas/vulnerabilidades reutilizando filas existentes → crear entrada de catálogo duplicada (`code` ya usado en la misma org) → `409` → referenciar `threat_ids` inexistente → `404`.
- Página `/dashboard/risks` (nueva): formulario de alta de activos y de riesgos con selección de amenazas/vulnerabilidades del catálogo, mapa de calor interactivo y gestión del catálogo (alta rápida de amenaza/vulnerabilidad). Enlazada en el sidebar. `npx tsc --noEmit` sin errores.

## 🟡 P3 — Tratamiento y vínculo con controles

**Cinco de seis requisitos hechos (2026-12-19).** Falta el 20: decidir cómo reduce el riesgo residual cada control (ver abajo).

| # | Requisito | Estado | Evidencia |
|---|-----------|--------|-----------|
| 19 | Modelo `RiskControl` (N:N con controles del SGSI) | ✅ | Tabla `risk_controls` (migración `20261222_12`), única por riesgo y control. El catálogo de controles es global; el aislamiento lo da el riesgo, que pertenece a un cliente. |
| 20 | Cálculo de riesgo residual tras controles | 🟡 | Sigue valorándose a mano (probabilidad × impacto residuales), y la regla 2 bloquea un residual mayor que el inherente. **Pendiente de decisión:** cuánto reduce cada control implementado. Inventar ese método cambiaría los puntajes de los informes sin que nadie lo haya aprobado. |
| 21 | Plan de tratamiento con responsable y fecha | ✅ | Cada control del plan lleva responsable (de la organización), fecha comprometida y estado (`planned`, `in_progress`, `implemented`). `POST`, `PATCH` y `DELETE /risks/{id}/controls`. |
| 22 | **Aceptar riesgo: rol admin+, justificación obligatoria, audit log** | ✅ | `POST /risks/{id}/accept` solo para administración, con justificación de 20 a 2000 caracteres. Guarda autor y fecha en el riesgo y la justificación en `risk.accepted`. El `PUT` ya no deja poner `accepted` ni `accept` (422), y deshacer una aceptación es de administración y queda como `risk.acceptance_revoked`. |
| 23 | Marca de inconsistencia: `treated` sin controles | ✅ | `RiskRead.inconsistencies`: «tratado sin controles» y «mitigar sin controles en el plan». La pantalla lo muestra en rojo. |
| 24 | Alerta de `review_date` vencida | ✅ | `risk_review_overdue` en `GET /alerts/active`, por día de Lima, solo para riesgos abiertos de clientes visibles. `RiskRead.review_overdue` lo marca en el registro. |

**Reglas de negocio que se aplican ahora.** Regla 1 (aceptar es de dirección), regla 3 (inconsistencia), regla 4 (alerta de revisión) y regla 6 (cerrar exige un control implementado; tampoco se puede quitar el único control implementado de un riesgo cerrado). Además, según la tabla de roles, asignar tratamiento o responsable es de administración: el colaborador recibe 403. El responsable de un riesgo, un activo o un control tiene que ser de la organización; antes no se comprobaba.

**Pantalla** (hasta el 25/12/2026; ahora la lista abre sin elegir cliente, ver [La lista primero](#la-lista-primero--25-de-diciembre-de-2026)). En `/dashboard/risks`, al elegir un cliente aparece «Registro y tratamiento»: cada riesgo con su tratamiento, estado y avisos, y al abrirlo, el plan de controles del SGSI aplicables a ese cliente y la acción «Aceptar riesgo» con su justificación.

### Verificación local de 25-P3 · 19 de diciembre de 2026

| Puerta | Resultado y evidencia |
|---|---|
| Pruebas nuevas | ✅ Pasó. `test_riesgos_tratamiento_25_p3.py`: `12 passed in 2.74s`. Cubren roles, aislamiento entre organizaciones, auditoría, cierre y alerta. |
| Pruebas de riesgos, alertas y accesos | ✅ Pasó. `186 passed in 54.45s`. |
| Suite backend completa | ✅ Pasó. `1926 passed, 1 skipped in 344.97s (0:05:44)`. La primera pasada encontró dos tablas sin clasificar (`risk_controls` en `filtro_lineas.py` y en `empezar_de_cero.py`); quedaron corregidas antes de esta. |
| Migración en PostgreSQL 16 efímero | ✅ Pasó. `test_alembic_bootstrap.py`: `2 passed in 8.70s`; `downgrade 20261222_11` borra la tabla y las tres columnas y `upgrade head` las devuelve. |
| TypeScript y ESLint de la pantalla con `--max-warnings 0` | ✅ Pasó. `npx tsc --noEmit` y ESLint con código 0. |
| Compilación con `npm run build` | ✅ Pasó. `✓ Compiled successfully in 6.0s`, `Finished TypeScript in 23.1s`, `✓ Generating static pages using 3 workers (70/70)`. |
| Navegador conectado a un backend real | ⏭️ No se ejecutó en local. Lo cubre el E2E del CI solo en las rutas que ya recorre. |

### La lista primero · 25 de diciembre de 2026

La pantalla abría con el mapa de calor, y para tratar un riesgo había que elegir antes un cliente. Ahora `/dashboard/risks` abre con el registro de todos los clientes, el puntaje vigente más alto primero (residual si existe).

- Cinco cifras filtran la lista: abiertos, altos y críticos, sin tratamiento, revisión vencida y cerrados. Un riesgo aceptado cuenta como abierto, igual que en Inicio.
- Cada riesgo se abre debajo de su fila, con valoración, tratamiento, controles y aceptación. Los permisos no cambian.
- Mapa, Activos y Catálogos son vistas de la misma pantalla. Vista, cliente, filtro y riesgo abierto van en la dirección, y los avisos de Inicio llevan a su riesgo.
- Corregido: la fecha de revisión y la de los controles salían un día antes, por leer una fecha sin hora como medianoche UTC.
- El mapa se arma con la misma consulta que la lista. `GET /risks/heatmap` sigue disponible, sin uso en el panel. Sin cambios en el servidor ni migraciones.

| Puerta | Resultado y evidencia |
|---|---|
| Pruebas del panel | ✅ Pasó. `tests 488, pass 488, fail 0`. |
| `tsc --noEmit` y `eslint . --max-warnings 0` | ✅ Pasó, código 0. |
| `next build` | ✅ Pasó, 75/75 páginas. |
| Chrome con servidor real y SQLite desechable | ✅ Pasó. Super admin y colaborador; 1440, 1024, 390 y 360 px; claro, oscuro y alto contraste. Sin errores HTTP ni desbordes. |
| Backend, Semgrep, Trivy y contrato OpenAPI | ⏭️ No se ejecutaron en local: no hay cambios en el servidor. Los corre el CI del PR. |

## ⏳ P4 — Generación automática

| # | Requisito | Estado |
|---|-----------|--------|
| 25 | Hallazgo `critical` → riesgo candidato precargado | ⏳ |
| 26 | `Device.criticality = critical` → activo sugerido | ⏳ |
| 27 | `data_classification = restricted` → confidencialidad 5 | ⏳ |
| 28 | Licencia vencida → vulnerabilidad "sin soporte" | ⏳ |
| 29 | Puerto de gestión sin ACL → vulnerabilidad de exposición | ⏳ |

## ⏳ P5 — Informes

| # | Requisito | Estado |
|---|-----------|--------|
| 30 | Export XLSX del registro de riesgos | ⏳ |
| 31 | PDF ejecutivo: top 10, distribución, evolución | ⏳ |
| 32 | Vista para rol `client` (solo sus riesgos) | ⏳ |

---

## Dependencias

| Depende de | Estado | Para qué |
|---|---|---|
| 05 Dispositivos | ✅ | Activos técnicos y su criticidad |
| 06 Revisiones | ✅ | Generación automática desde hallazgos (P4) |
| 24 Cumplimiento | ✅ | [Catálogo de controles disponible](24-MODULO-CUMPLIMIENTO-SGSI.md). El vínculo con riesgos corresponde a 25-P3. |
| 18 Alertas | ✅ | Alerta de revisión vencida (P3) |

---

## 🎓 Alineación académica

- **Curso Seguridad de la Información** — la evaluación de riesgos es el núcleo del SGSI (entregable U2)
- **Curso Auditoría de Sistemas** — la auditoría verifica que el tratamiento se ejecutó
- **Entregable E5** (CE032) del perfil de egreso

El mapa de calor es, además, el artefacto que mejor funciona en una sustentación: se entiende en tres segundos sin explicación técnica.
