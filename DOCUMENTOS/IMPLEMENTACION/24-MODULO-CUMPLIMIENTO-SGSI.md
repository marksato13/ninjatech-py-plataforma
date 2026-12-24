# Implementación — Módulo Cumplimiento y SGSI

> [Plan y alcance](../PLANIFICACION/24-MODULO-CUMPLIMIENTO-SGSI.md) · Creado el 2026-08-05 · Revisado el 2026-12-14 en `5ec0a0f` (33-P-12).

**P1 completa.** La [API de cumplimiento](../../PY-MK/backend/app/modules/compliance/routers/router.py) y la pantalla de controles permiten mantener la Declaración de Aplicabilidad de cada cliente. La guía sigue en `/dashboard/sgsi`.

---

## ✅ P1 — Catálogo y Declaración de Aplicabilidad

| # | Requisito | Estado | Notas |
|---|-----------|--------|-------|
| 1 | Modelo `ComplianceFramework` | ✅ | `db/models/compliance.py` — global, sin `organization_id` (catálogo, no dato de negocio) |
| 2 | Modelo `ComplianceControl` con jerarquía | ✅ | `parent_code` derivado del código (`A.5.1` → `A.5`) |
| 3 | Modelo `ClientControlStatus` | ✅ | El núcleo de la SoA, `UniqueConstraint(client_id, control_id)` |
| 4 | Migración Alembic | ✅ | `20260809_04_compliance.py` |
| 5 | **Seed ISO 27001:2022 — 93 controles del Anexo A** | ✅ | `modules/compliance/iso27001_2022.py` — 37 Organizacional + 8 Personas + 14 Físico + 34 Tecnológico. ⚠️ Cargado de memoria del modelo (no del texto oficial, que es de pago) — **verificar códigos y títulos contra el estándar comprado antes de un compromiso de auditoría real con un cliente**, la advertencia queda en el propio archivo |
| 6 | Categorización ISO 27002:2022 (4 categorías) | ✅ | `category` en cada control: Organizational/People/Physical/Technological |
| 7 | `GET/PUT /compliance/controls` | ✅ | `GET` lista con estado efectivo; `PUT /compliance/controls/{id}?client_id=` crea o actualiza la fila de la SoA |
| 8 | `GET /compliance/soa?client_id=` | ✅ | Resumen + arreglo completo de controles con estado |
| 9 | Validación: `not_applicable` exige justificación | ✅ | 422 si falta — validado ANTES de tocar la sesión de BD (ver nota de bug abajo) |
| 10 | Cálculo de % sobre controles aplicables | ✅ | Excluye `not_applicable` del denominador |
| 11 | ~~Página `/dashboard/compliance` con listado y filtros~~ | ✅ | `/dashboard/compliance` muestra filtros, resumen global y controles por cliente. |
| 12 | ~~Edición inline de estado y madurez~~ | ✅ | El editor valida la justificación y la madurez, impide cambiar de cliente mientras se edita y conserva el borrador si falla el guardado. |

Validado con `tests/test_compliance_soa.py`: seed carga exactamente 93 controles (vía la función real de seed, no datos insertados a mano en el test), defaults sin fila previa, persistencia de campos, `not_applicable` sin justificación → 422, cálculo de % excluyendo no aplicables, aislamiento cross-tenant, colaborador consulta pero no edita.

**Bug encontrado y corregido en el camino:** la validación de `not_applicable`/`justification` originalmente ocurría *después* de mutar el objeto SQLAlchemy y hacer `db.add()`, así que un rechazo (422) dejaba la sesión con un registro pendiente sin commit — el siguiente request sobre esa misma sesión fallaba con 500. Se reordenó para validar antes de tocar la sesión.

### Verificación local de 24-P1 · 16 de diciembre de 2026

La evidencia de Dispositivos ya está disponible en la rama de revisión. Las demás fuentes y el análisis de brechas siguen pendientes.

La página usa la habilitación SGSI y el menú de Ninja Sec. Ocultar el módulo también deshabilita su acceso en el servidor.

**✅ Pasó** la selección de pruebas con datos ficticios y SQLite temporal. Desde `PY-MK/backend` se ejecutó `PYTHONPATH=. pytest -q tests/test_compliance_soa.py tests/test_modulos_por_persona.py tests/test_menus_por_rol.py tests/test_accesos_niveles.py tests/test_navegacion_registro.py tests/test_alcance_por_cliente.py tests/test_menu_por_linea.py`.

```text
============================= test session starts =============================
================ 179 passed, 14 warnings in 348.98s (0:05:48) =================
TEST_EXIT=0 SQLITE_TEMP_REMOVED=True
```

**✅ Pasaron** las pruebas de componentes con `node --test --test-concurrency=2 tests/sidebar.mjs tests/compliance.mjs`, ESLint sobre los archivos modificados y TypeScript sin emitir archivos.

```text
ℹ tests 26
ℹ suites 0
ℹ pass 26
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 57885.5493
NODE_EXIT=0
ESLINT_EXIT=0
TSC_EXIT=0
```

**✅ Pasó** la comprobación en Chromium con respuestas simuladas en memoria.

```text
360 OK mensajes 403, 404, 422 y 500 con SweetAlert2, borrador conservado
1180 OK guardado, cambio de cliente, sin desborde ni errores JS
playwright exit=0
```

**⏭️ No se ejecutó** el recorrido completo contra un servidor real durante esta prueba local. El CI del PR se consulta por separado.

## 🟡 P2 — Evidencia derivada

| # | Requisito | Estado | Control ISO |
|---|-----------|--------|-------------|
| 13 | Modelo `ControlEvidence` (manual + derivada) | ⏳ | — |
| 14 | Motor de evidencia derivada por `source_query` | 🟡 | Consulta derivada y actualizable para Dispositivos. El motor compartido con las demás fuentes sigue pendiente. |
| 15 | Evidencia A.5.9 desde Dispositivos | ✅ | Inventario activo del cliente, con presencia de propietario y clasificación por equipo. |
| 16 | Evidencia A.5.10 / A.5.12 desde `data_classification` | ✅ | Clasificación por equipo y distribución para todo el inventario del cliente. |
| 17 | Evidencia A.5.15 desde matriz de roles | 🟡 | Acceso al portal por cliente disponible. Matriz de roles internos pendiente. |
| 18 | Evidencia A.5.16 desde Usuarios | 🟡 | Estado de cuentas vinculadas e historial de concesión y retiro del portal disponibles. Ciclo de vida organizacional pendiente. |
| 19 | Evidencia A.5.24 desde Tickets | ✅ | Incidentes de seguridad y primera atención interna registrada. |
| 20 | Evidencia A.8.8 desde Revisiones | ✅ | Totales de hallazgos abiertos por severidad, por cliente y con alcance de Revisiones. |
| 21 | Evidencia A.8.9 desde Topología | ✅ | Cobertura y diferencias de las dos últimas configuraciones Cisco IOS guardadas por equipo visible. |
| 22 | Evidencia A.8.15 desde Audit Log | ⏳ | Registro de eventos |
| 23 | Evidencia A.8.16 desde Alertas | ⏳ | Monitoreo |
| 24 | Marca "no verificado" si `implemented` sin evidencia | ⏳ | 🔴 regla clave |

### Evidencia de Dispositivos

La consulta por cliente sirve a A.5.9, A.5.10 y A.5.12. Calcula totales sobre el inventario activo y presenta hasta 100 equipos por ID. Solo indica si hay propietario. El responsable técnico se registra en otro campo. Las clasificaciones desconocidas quedan como «Sin clasificar». Se excluyen equipos con sede e integración atribuidas a clientes distintos.

El servidor exige lectura tanto de SGSI como de Dispositivos y comprueba el alcance del cliente. Consultar o actualizar esta vista no escribe en la Declaración de Aplicabilidad. La evidencia de clasificación tampoco acredita por sí sola el uso aceptable del activo.

- ✅ Pruebas de API y Declaración de Aplicabilidad con datos ficticios. `17 passed, 2 warnings in 9.42s`.
- ✅ Regresión de SGSI y sincronización de Arquitectura tras compartir el filtro. `30 passed, 2 warnings in 12.71s`.

- ✅ Verificación conjunta final del backend. 40 pruebas pasaron con SQLite temporal. La verificación local no usó PostgreSQL.
- ✅ Frontend. 12 pruebas pasaron, junto con ESLint y TypeScript. Chromium verificó 125 equipos con datos ficticios a 1280 y 390 píxeles, incluidos recálculo, cambio de cliente y reintento.

### Evidencia de Tickets para A.5.24

La vista toma incidencias de categoría `incident` del cliente seleccionado. Cuenta como primera atención la transición registrada más temprana de Abierto o Pendiente a En curso, desde la apertura, realizada por personal interno de la organización. Las notas manuales, el cierre y las solicitudes de cambio no acreditan esa atención. Un ticket sin ese evento muestra «Sin atención registrada». El tiempo se muestra en minutos completos.

Se requieren permisos de lectura en SGSI y Tickets. El detalle presenta hasta 100 tickets, con los más recientes primero, y los totales se calculan sobre todos los incidentes visibles. Se muestran identificador, estado y tiempos. Consultar la evidencia conserva el cumplimiento declarado y no mide la respuesta comunicada al cliente.

- ✅ Backend en SQLite temporal. 29 passed, 2 warnings in 17.03s.
- ✅ Frontend. 16 tests, 16 pass, 0 fail. ESLint y TypeScript pasaron. Chromium usó respuestas simuladas.
- ⏭️ PostgreSQL y recorrido contra servidor completo omitidos en local. Se verifican en el CI.


### Evidencia de Revisiones para A.8.8

El panel agrupa los hallazgos en estado «Abierto» por severidad. Los hallazgos en progreso, resueltos o aceptados quedan fuera de ese conteo. El número de revisiones visibles permite distinguir la ausencia de revisiones de una revisión sin hallazgos abiertos. La consulta se actualiza con los cambios en Revisiones.

El servidor comprueba lectura de SGSI, lectura de Revisiones y alcance del cliente. El colaborador solo aporta sus revisiones asignadas. La respuesta contiene totales y severidades. Consultar la evidencia conserva el cumplimiento declarado.

- Backend con SQLite local. 40 pruebas pasaron, incluidas 11 de A.8.8.
- Frontend. 20 pruebas pasaron. Chromium verificó estados y permisos con respuestas simuladas a 1280 y 390 píxeles.

### Evidencia de Topología para A.8.9

SGSI muestra cuántos equipos activos del cliente tienen configuraciones guardadas y análisis interpretables. Compara las dos últimas versiones guardadas de cada equipo, ordenadas por fecha de carga e identificador. Compara interfaces, VLAN y rutas estáticas Cisco IOS. El orden de los registros y las advertencias del parser quedan fuera del cálculo. Una versión inválida o sin elementos reconocidos impide comparar ese par.

El servidor aplica el alcance de organización, cliente y línea de negocio y exige lectura de SGSI y Dispositivos. El panel muestra conteos agregados. Describe capturas guardadas y deja el cumplimiento declarado a criterio del usuario.

- ✅ Backend SQLite temporal. `19 passed, 2 warnings in 10.81s`, incluidas 9 pruebas nuevas de A.8.9.
- ✅ Frontend. `tests 21`, `pass 21`, `fail 0`. `ESLint exit 0` y `tsc exit 0`.
- ✅ Chromium local con respuestas simuladas. `OK A.8.9, 12 equipos, 5 comparables, 2 cambios y 25 % declarado 1280` y el mismo recorrido a 390 píxeles. Incluyó 403, reintento, cambio de cliente y retirada de permiso.
- ⏭️ Suite global, PostgreSQL y navegador contra servidor completo reservados para el CI.

Validación conjunta de A.8.8 y A.8.9. SQLite temporal: `53 passed, 2 warnings in 18.39s`. Frontend: `tests 25`, `pass 25`, `fail 0`, `ESLint y TypeScript exit 0`.

### Evidencia de acceso al portal para A.5.15 y A.5.16

Se cuentan los perfiles vinculados al cliente, las cuentas de portal habilitadas y los vínculos cuya cuenta no está habilitada. Cuenta habilitada significa que conserva el rol de cliente, está activa en ambos campos de estado y no está archivada. La lectura se calcula en el momento y exige un rol administrativo, acceso a SGSI, Clientes y Usuarios, y visibilidad del cliente en la organización y las líneas asignadas.

A.5.16 agrega concesiones y retiros del vínculo registrados en Auditoría para ese cliente. Los administradores con alcance restringido reciben los conteos vigentes y un historial no disponible. Los agregados excluyen nombres, correos y metadatos de los registros. Consultar la evidencia conserva el cumplimiento declarado.

El corte cubre únicamente el portal por cliente. La matriz de roles internos, los cambios de rol y las altas y bajas organizacionales siguen pendientes. Una cuenta habilitada acredita el estado del vínculo, sin comprobar inicio de sesión ni uso de funciones.

- ✅ SQLite temporal. `12 passed, 2 warnings in 24.10s`, incluidas siete pruebas nuevas de evidencia.
- ✅ Frontend. `tests 30`, `pass 30`, `fail 0`, `ESLint exit 0`, `tsc exit 0`.
- ✅ Chromium local con datos simulados. `OK A.5.15 cuentas, A.5.16 historial, 50 % declarado 1280` y el mismo caso a 390 píxeles. Se verificaron 403, reintento, cambio de cliente y retiro del permiso Usuarios.
- ⏭️ PostgreSQL y navegador con el servidor completo se verifican en CI.

## ⏳ P3 — Gap analysis y export

| # | Requisito | Estado |
|---|-----------|--------|
| 25 | Comparación estado actual vs. objetivo | ⏳ |
| 26 | Priorización por riesgo (consume módulo 25) | ⏳ |
| 27 | Plan de implementación con responsable y fecha | ⏳ |
| 28 | **Export SoA a XLSX** | ✅ 2026-12-19. `GET /compliance/soa/export-xlsx?client_id=`, mismo alcance que `/soa`. Botón «Exportar a Excel» en Controles del SGSI. Deja `compliance.soa_exported` en auditoría. |
| 29 | **Export SoA a PDF** | ⏳ |
| 30 | Panel: % global, radar de 4 categorías, evolución | ⏳ |
| 31 | Vista ejecutiva para el rol `client` | ⏳ |

### Exportación de la SoA a XLSX · 19 de diciembre de 2026

El libro trae el cliente, el marco, el porcentaje de cumplimiento y la hora de Lima, y una fila por cada control con categoría, aplicabilidad, justificación, implementación, madurez, responsable, fecha objetivo y última actualización. Lleva filtros y la cabecera fija. Avisa de que los títulos del catálogo de la plataforma no salen del texto oficial de la norma, igual que `iso27001_2022.py`.

De paso, `PUT /compliance/controls/{id}` ya no acepta como responsable a un usuario de otra organización (404).

- ✅ Pruebas nuevas: `test_soa_exportar_xlsx.py`, `5 passed in 1.27s`. Cubren los 93 controles, el estado editado, la auditoría, el 404 de otra organización, el alcance del colaborador, el 403 del portal y el responsable ajeno.
- ✅ Suite backend completa: `1919 passed, 1 skipped in 333.25s (0:05:33)`.
- ✅ Frontend: `npm test` con `# pass 430`, `# fail 0`; TypeScript y ESLint con código 0; `npm run build` con `✓ Generating static pages using 3 workers (70/70)`.
- ⏭️ Abrir el libro en Excel o LibreOffice: no se hizo; la prueba lo relee con openpyxl.

## ⏳ P4 — Segundo marco

| # | Requisito | Estado |
|---|-----------|--------|
| 32 | Seed NIST CSF 2.0 | ⏳ |
| 33 | Mapeo cruzado ISO 27001 ↔ NIST CSF | ⏳ |
| 34 | Seed Ley 29733 (Protección de Datos - Perú) | ⏳ |

---

## Dependencias

| Depende de | Estado | Impacto |
|---|---|---|
| 05 Dispositivos | ✅ | Evidencia A.5.9 / A.5.10 / A.5.12 |
| 16 Auditoría | ✅ | Evidencia A.8.15 |
| 06 Revisiones | ✅ | Evidencia A.8.8 |
| 07 Tickets | ✅ | Evidencia A.5.24 |
| 18 Alertas | ✅ | Evidencia A.8.16 |
| 23 Topología P3 | ✅ | [Análisis de configuraciones](23-MODULO-TOPOLOGIA.md) disponible. Fuente de la evidencia A.8.9 de 24-P2. |
| 25 Riesgos | 🟡 | Registro y vínculo con controles disponibles en [25-P3](25-MODULO-RIESGOS.md). Falta usarlos para priorizar brechas. |

---

## 🎓 Alineación académica

| Fase | Entregable | Peso |
|---|---|---|
| P1 | U1 — Análisis de normativas | 15% |
| P2 | U2 — Diseño preliminar del SGSI | 25% |
| P3 | U3 — Plan de implementación | 30% |

Curso **Seguridad de la Información** + entregable **E5** (CE032) del perfil de egreso. Los tres productos suman el 70% de la nota del curso.
