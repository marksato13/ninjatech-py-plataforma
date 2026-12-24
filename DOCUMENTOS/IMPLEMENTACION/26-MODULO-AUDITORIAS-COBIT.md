# Implementación — Módulo Auditorías de Sistemas

> [Plan y alcance](../PLANIFICACION/26-MODULO-AUDITORIAS-COBIT.md) · Creado el 2026-08-05 · Revisado el 2026-12-14 en `5ec0a0f` (33-P-12).

**P1 completa.** La [API de auditorías](../../PY-MK/backend/app/modules/audits/routers/router.py) y el panel permiten crear encargos y descargar sus planes. El colaborador consulta solo sus encargos asignados dentro de su alcance de clientes.

---

## ✅ P1 — Encargo y plan de auditoría

| # | Requisito | Estado | Notas |
|---|-----------|--------|-------|
| 1 | Modelo `Audit` con tipo, marco, cronograma y opinión | ✅ | `db/models/audit.py` — no confundir con `AuditLog` (log técnico) |
| 2 | Migración Alembic | ✅ | `20260809_05_audits.py` |
| 3 | Correlativo automático `AUD-2026-NNN` | ✅ | Por organización y año — cuenta auditorías del año actual de esa org y suma 1, sin colisión entre organizaciones |
| 4 | `GET/POST/PUT /audits` con guard por organización | ✅ | `modules/audits/routers/router.py`. El panel edita el encargo desde el 24/12/2026 (#526) |
| 5 | **Validación de independencia del auditor** | ✅ | Derivada de `ProjectMember`: si el auditor propuesto es miembro de algún proyecto del cliente auditado, se rechaza con 422. No existe un campo "responsable operativo" dedicado en `Client`, así que se usa la señal ya existente en el modelo de datos |
| 6 | ~~Página `/dashboard/audits` con listado y filtros~~ | ✅ | `/dashboard/audits` incluye búsqueda, paginación, filtros y descarga de cada plan en PDF. El servidor valida también el alcance para la descarga. |
| 7 | ~~Formulario de alta: objetivo, alcance, criterios, equipo~~ | ✅ | Alta con objetivo, alcance, marco, tipo, fechas y responsable activo. Se valida la independencia del auditor al crear y reasignar. |
| 8 | **Export del Plan de Auditoría a PDF** | ✅ | `GET /audits/{id}/plan-pdf` — objetivo, alcance, criterios, equipo, cronograma y recursos, motor ReportLab propio (no acoplado a `reports/services/pdf_service.py`) |

Validado con `tests/test_audits.py`: correlativo incremental, auditor responsable operativo bloqueado (422), auditor sin conflicto permitido, PDF válido (`%PDF` + secciones), aislamiento cross-tenant, colaborador consulta pero no crea.

### Verificación local de 26-P1 · 16 de diciembre de 2026

El equipo del plan se representa con un auditor líder y el criterio con el marco elegido. La asignación de pruebas a más auditores sigue en P2.

La página usa la habilitación SGSI y el menú de Ninja Sec. Ocultar el módulo también deshabilita su acceso en el servidor.

**✅ Pasó** la selección de pruebas con datos ficticios y SQLite temporal. Desde `PY-MK/backend` se ejecutó `PYTHONPATH=. pytest -q tests/test_audits.py tests/test_audits_esquema.py tests/test_modulos_por_persona.py tests/test_menus_por_rol.py tests/test_accesos_niveles.py tests/test_navegacion_registro.py tests/test_alcance_por_cliente.py tests/test_menu_por_linea.py`.

```text
============================= test session starts =============================
================ 187 passed, 14 warnings in 232.61s (0:03:52) =================
TEST_EXIT=0 SQLITE_TEMP_REMOVED=True
```

**✅ Pasaron** las pruebas de componentes con `node --test --test-concurrency=2 tests/sidebar.mjs tests/audits.mjs`, ESLint sobre los archivos modificados y TypeScript sin emitir archivos.

```text
ℹ tests 27
ℹ suites 0
ℹ pass 27
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 16731.6171
NODE_EXIT=0
ESLINT_EXIT=0
TSC_EXIT=0
```

**✅ Pasó** la comprobación en Chromium con respuestas simuladas en memoria.

```text
OK alta ficticia, envío bloqueado durante guardado, cierre, recarga y filtros limpios. 1320x725 oscuro y 375x810 claro sin desbordamiento horizontal.
OK colaborador solo ve encargos asignados, admin de lectura sin alta, acceso denegado, error de listado, reintento y estado vacío.
Solicitudes de red: 0
exit=0
```

**⏭️ No se ejecutó** el recorrido completo contra un servidor real durante esta prueba local. El CI del PR se consulta por separado.

## ✅ P2 — Programa de trabajo

| # | Requisito | Estado | Evidencia |
|---|-----------|--------|-----------|
| 9 | Modelo `AuditProgram` con procedimiento y resultado | ✅ | `AuditProgramItem` en `db/models/audit.py`, tabla `audit_program_items` (migración `20261222_13`). Una prueba por fila: objetivo, procedimiento, auditor, resultado, madurez, notas y fecha de la prueba. |
| 10 | Seed del catálogo de objetivos COBIT 2019 | ✅ | Los 40 objetivos en `modules/audits/cobit2019.py`, catálogo fijo en código como el del Anexo A, servido en `GET /audits/cobit-objectives`. ⚠️ Escrito de memoria: verificar contra la publicación de ISACA antes de un encargo real. |
| 11 | Asignación de pruebas a auditores | ✅ | Administración y el auditor líder arman el programa. El auditor asignado pasa la misma regla de independencia que el líder (ISO 19011) y ve el encargo y su cliente: `alcance.py` suma las pruebas asignadas al motivo «auditoria». |
| 12 | Registro de resultado (`effective` a `ineffective`) | ✅ | `not_tested`, `effective`, `partially_effective`, `ineffective`. El asignado registra solo sus pruebas y solo resultado, madurez y notas. Registrar fija `tested_at`; volver a «sin probar» la borra. Una prueba con resultado no se borra. |
| 13 | Nivel de madurez 0-5 por objetivo | ✅ | Por prueba, validado en esquema y con `CHECK` en la base. |
| 14 | Vista de avance en porcentaje | ✅ | `GET /audits/{id}/program` devuelve total, probadas, porcentaje y recuento por resultado. La pantalla de encargos abre el programa de cada auditoría. |

Con la auditoría cerrada, el programa queda de solo lectura (422 al escribir). Cada alta, cambio y baja queda en el audit log (`audit.program_item_*`).

### Verificación local de 26-P2 · 19 de diciembre de 2026

| Puerta | Resultado y evidencia |
|---|---|
| Pruebas nuevas | ✅ Pasó. `test_auditoria_programa_26_p2.py`: 8 casos con roles, independencia, cierre, borrado, otra organización y colaborador sin asignación. Con `test_alcance_por_cliente.py` y `test_audits.py`: `53 passed in 9.78s`. |
| Suite backend completa | ✅ Pasó. `1934 passed, 1 skipped in 370.18s (0:06:10)`. |
| Migración en PostgreSQL 16 efímero | ✅ Pasó. `test_alembic_bootstrap.py`: `2 passed in 10.83s`; `downgrade 20261222_12` quita la tabla y `upgrade head` la vuelve a crear con sus 11 columnas. |
| Frontend | ✅ Pasó. `npm test`: `# tests 431`, `# pass 431`, `# fail 0`. TypeScript y ESLint con código 0. `npm run build`: `✓ Compiled successfully in 16.4s` y `✓ Generating static pages using 3 workers (70/70)`. |
| Navegador contra servidor real | ⏭️ No se ejecutó en local. |

## ⏳ P3 — Hallazgos

| # | Requisito | Estado |
|---|-----------|--------|
| 15 | Modelo `AuditFinding` con los **5 atributos ISO 19011** | ⏳ 🔴 |
| 16 | Formulario que **obliga** condición/criterio/causa/efecto/recomendación | ⏳ 🔴 |
| 17 | Respuesta de la dirección auditada | ⏳ |
| 18 | Plan de acción con responsable y fecha | ⏳ |
| 19 | Vínculo `accepted_risk` → riesgo aceptado del módulo 25 | ⏳ |
| 20 | Cierre de hallazgo con evidencia | ⏳ |

## ⏳ P4 — Informe final

| # | Requisito | Estado |
|---|-----------|--------|
| 21 | Modelo `AuditEvidence` (manual + derivada) | ⏳ |
| 22 | **Export del Informe Final a PDF** con estructura normativa | ⏳ |
| 23 | Secciones: resumen ejecutivo, alcance, metodología, hallazgos, opinión, plan, anexos | ⏳ |
| 24 | Validación: no se emite si hay pruebas sin resultado | ⏳ 🔴 |
| 25 | Opinión emitida solo por el `lead_auditor` | ⏳ 🔴 |
| 26 | Cliente ve la auditoría solo con `status = closed` | ⏳ 🔴 |

## ⏳ P5 — Evidencia derivada

| # | Requisito | Estado | Origen |
|---|-----------|--------|--------|
| 27 | Extracto del audit log por periodo | ⏳ | Módulo 16 |
| 28 | Hallazgos de revisiones técnicas como evidencia | ⏳ | Módulo 06 |
| 29 | Estado de controles del SGSI | ⏳ | Módulo 24 |
| 30 | Inventario de activos con propietario | ⏳ | Módulo 05 |
| 31 | Papeles de trabajo inmutables tras el cierre | ⏳ 🔴 | — |

## ⏳ P6 — Seguimiento

| # | Requisito | Estado |
|---|-----------|--------|
| 32 | Auditoría tipo `follow_up` enlazada a una previa | ⏳ |
| 33 | Verificación de cierre de hallazgos anteriores | ⏳ |
| 34 | Comparativa de madurez entre auditorías | ⏳ |

---

## Dependencias

| Depende de | Estado | Impacto |
|---|---|---|
| 16 Auditoría (audit log) | ✅ | Evidencia derivada (P5) |
| 06 Revisiones | ✅ | Evidencia técnica (P5) |
| 13 Usuarios | ✅ | Auditores y validación de independencia |
| 24 Cumplimiento | ✅ | [Estado de controles disponible](24-MODULO-CUMPLIMIENTO-SGSI.md) como fuente para P5. |
| 25 Riesgos | ⏳ | El vínculo de P3 requiere la aceptación de riesgos de [25-P3](25-MODULO-RIESGOS.md). |

---

## 🎓 Alineación académica

| Fase | Entregable del curso | Peso |
|---|---|---|
| **P1** | Plan de Auditoría | **25%** |
| **P4** | Informe Final de Auditoría + sustentación | **30%** |

**55% de la nota** del curso Auditoría de Sistemas sale de dos exports de este módulo. Construirlo **produce** el entregable en lugar de duplicar trabajo.

Aplicado sobre la infraestructura de Franco's SAC, además genera evidencia para la rúbrica E5 "Registro y Auditoría" del perfil de egreso.

---

## ⚠️ Nota sobre el nombre

Coexisten dos módulos con nombre parecido y hay que mantenerlos separados en la UI:

| Módulo | Nombre en el sidebar | Qué es |
|---|---|---|
| 16 | **Registro de actividad** | Audit log técnico, inmutable |
| 26 | **Auditorías** | Encargos formales de auditoría |

Usar etiquetas distintas evita confundir al usuario y al equipo.
