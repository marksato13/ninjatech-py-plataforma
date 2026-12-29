# Implementación - Ninja Dev: operación y gestión de clientes

> [Plan de operación y clientes](../PLANIFICACION/35-NINJA-DEV-OPERACION-Y-CLIENTES.md) · Creado el 2026-11-25 · Revisado en `5ec0a0f` el 2026-12-14 (33-P-12).

Las ocho entregas están integradas en `develop`. Mantenimiento y SLA se publicaron en #641, sin contratos precargados.

## Trabajo pendiente

| ID | Estado | Criterio de cierre |
|---|---|---|
| ~~35-P-04~~ | Integrado en [#636](https://github.com/marksato13/ninjatech-py-plataforma/pull/636) · Estimador de costos | Tarifas visibles solo para administradores, versión aprobada inmutable y propuesta editable de hitos de pago C3. La cotización desde plantilla de 35-P-06 cubre el documento. |
| ~~35-P-07~~ | Integrado en #639 · Mantenimiento y SLA | Acuerdos mensuales opcionales por sistema. Se deben pactar los valores para cada cliente. |

### 35-P-04 · Estimación y propuesta de cobro

En **Proyectos → Centro** el colaborador asignado con escritura propone sus horas para un rol. Si vuelve a indicar el mismo rol, se actualiza su propuesta. No recibe costos, tarifas ni totales. Administración necesita acceso a Proyectos y a Solicitudes y cotizaciones. El nivel más restrictivo de ambos gobierna la edición. Se mantiene el alcance de organización y línea.

1. Con **Estimación de costos**, administración combina horas, infraestructura, licencias y soporte. Una tarifa anterior solo se ofrece para el mismo proyecto, rol y moneda. Cada partida aplica su riesgo y redondea al céntimo antes de sumar. Los conceptos mensuales tienen total propio.
2. Guardar genera una versión. Enviar a revisión es interno. Una versión en revisión se aprueba o se devuelve. Las correcciones se guardan como otra versión sin sobrescribir las anteriores. Una edición desactualizada se rechaza con HTTP 409.
3. En una versión aprobada, para un proyecto con cliente y sin plan previo, se ingresa el precio comercial y se ajustan los hitos sugeridos (50 %, 30 % y 20 %). Las fechas opcionales se guardan como días de calendario. No se cargan los importes internos en el formulario. Los porcentajes deben sumar 100 % y el último importe absorbe el redondeo.
4. **Revisar y publicar hitos** solicita confirmación. Solo al aceptar se crean los hitos pendientes que ve el cliente. Si ya existe un plan se administra en Hitos de pago. La publicación por estimación se registra una sola vez por proyecto, incluso si después se eliminan hitos manualmente.
5. En **Documentos → Cotización del proyecto**, la plantilla 35-P-06 toma los hitos comerciales y prepara un borrador interno. Administración revisa impuestos, alcance y condiciones antes de publicarlo. Este flujo no procesa pagos bancarios ni envía correos.

**Revisión especial.** La migración `20261229_05` crea cinco tablas sin importar tarifas. La `20261229_06` asigna a las partidas la organización de su estimación. La reversión elimina las tablas de estimaciones, tarifas, horas y constancias de publicación. Los hitos de pago ya creados permanecen. En una instalación con datos se debe preservar ese historial antes de una reversión.

[Reglas y transiciones](../../PY-MK/backend/app/modules/payments/estimator.py) · [Permisos y cotización](../../PY-MK/backend/tests/test_estimates.py) · [Cálculo de los hitos](../../PY-MK/frontend/tests/estimates.mjs)

### Verificación local de 35-P-04 · 29 de diciembre de 2026

| Estado | Prueba | Salida |
|---|---|---|
| Pasó | Estimaciones, pagos, alcance por línea y permisos individuales | `115 passed, 5 warnings in 964.48s (0:16:04)` |
| Pasó | Estimador con la comprobación adicional de cotización y plantillas. Esta corrida repite las tres pruebas del estimador | `14 passed, 2 warnings in 134.34s (0:02:14)` |
| Pasó | Interfaz, Centro, cobros y expediente | `ℹ tests 35` · `ℹ pass 35` · `ℹ fail 0` · `tests=0 eslint=0 tsc=0` |
| Pasó | PostgreSQL 16 desechable con Alembic | `Running upgrade 20261229_04 -> 20261229_05` · `Running downgrade 20261229_05 -> 20261229_04` · `Running upgrade 20261229_04 -> 20261229_05` |
| Pasó | Chrome local con datos de ejemplo, pantalla de 1440 px y 390 px | `PASS Chrome edición, aprobación, cancelar, confirmar, móvil` · `documento 201` · `PASS documento sin costos` |
| Pasó | Teclado y roles en Chrome | `PASS sin consultas de cobros` · `collab PASS Proponer horas al proyecto` · `admin PASS Estimación de costos` |
| Falló | Primera ejecución del PR, antes de clasificar las tablas | `FAILED tests/test_empezar_de_cero.py::test_toda_tabla_esta_clasificada` · `1 failed, 2268 passed` |
| Pasó | Clasificación corregida, dependencias y tres pruebas de estimaciones | `5 passed, 2 warnings in 45.38s` |
| Pasó | Partidas de una estimación ya guardada, migración 20261229_06, reversión a 05 y reaplicación | `No new upgrade operations detected.` · 2 de 2 partidas mantuvieron su organización. |
| Pasó | Prueba de mutación en SQLite temporal. Al retirar el control de escritura de Cotizaciones la prueba falló como se esperaba | `AssertionError: assert 201 == 403` · `Mutación en SQLite temporal detectada.` |
| No se ejecutó | Suite completa local, envío externo ni producción | Se probaron módulos afectados y el flujo con datos sintéticos. El servidor de correo estaba desconectado. El alcance se limita a una rama para revisión. |

El caso del navegador usa S/ 34,95 de costo único y S/ 7,68 mensual. La cotización de ejemplo usa S/ 100,01. Al cancelar no se crean hitos. Al confirmar el reparto 45/30/25 quedan S/ 45,00, S/ 30,00 y S/ 25,01. Cliente y aliado se probaron por API. La prueba de Chrome cubrió administración, superadministración y colaborador.

## Entregas integradas

| ID | Entrega | Evidencia |
|---|---|---|
| ~~35-P-01~~ | Sistemas del cliente y entornos | #53 y #66. [Sistemas](../../PY-MK/frontend/src/app/%28admin%29/dashboard/sistemas/page.tsx), ficha con entornos, pestaña del cliente y [Mis sistemas](../../PY-MK/frontend/src/app/%28portal%29/portal/sistemas/page.tsx). [Pruebas de sistemas](../../PY-MK/backend/tests/test_sistemas_del_cliente.py). |
| ~~35-P-02~~ | Registro de despliegues | #58 y #66. [Despliegues](../../PY-MK/frontend/src/app/%28admin%29/dashboard/despliegues/page.tsx) y bloque de la ficha del sistema. [Pruebas de registro](../../PY-MK/backend/tests/test_registro_de_despliegues.py). |
| ~~35-P-03~~ | Solicitudes de cambio en Tickets | #57 y #68. [Estimar, decidir y convertir en tarea](../../PY-MK/frontend/src/components/tickets/solicitud-cambio.tsx). [Pruebas de solicitudes](../../PY-MK/backend/tests/test_solicitudes_de_cambio.py). |
| ~~35-P-05~~ | Pruebas de aceptación (UAT) | #61, #68 y #248. [Casos, decisión del cliente y cobertura](../../PY-MK/frontend/src/components/uat/pruebas-aceptacion.tsx). [Pruebas de aceptación](../../PY-MK/backend/tests/test_pruebas_de_aceptacion.py). |
| ~~35-P-06~~ | Documentos desde plantilla | #203 creó el [acta de conformidad](../../PY-MK/backend/tests/test_acta_conformidad.py) y #218 incorporó [propuesta, alcance, acta de inicio y cotización](../../PY-MK/backend/tests/test_documentos_desde_plantilla.py). Los documentos se crean como borradores internos. |
| ~~35-P-08~~ | Panel Ninja Dev | #66. [Panel](../../PY-MK/frontend/src/app/%28admin%29/dashboard/panel-dev/page.tsx#L24) con sistemas en producción, vencimientos a 30 días, despliegues fallidos o revertidos, cambios y aceptación de hasta 25 proyectos. |

## Evidencia histórica de integración

Los siguientes resultados corresponden a la implementación original. La conciliación del 2026-12-14 verificó los archivos y los PR en el historial local.

- **35-P-01** · Migración `20261201_01` y 9 pruebas, 3 mutaciones detectadas. El cliente no veía el repositorio, la ubicación de claves, los entornos ocultos ni los despliegues fallidos en PostgreSQL desechable.
- **35-P-02** · Migración `20261201_02` y 7 pruebas, 4 mutaciones detectadas. Al registrar `ok` en `prod` sin checklist se obtuvo `422`. Se comprobó la publicación única del avance «Versión X publicada».
- **35-P-03** · Migración `20261201_03` y 5 pruebas de flujo, garantía, permisos, aislamiento y auditoría, con 3 mutaciones detectadas.
- **35-P-05** · Migración `20261202_01`, 7 pruebas, 4 mutaciones detectadas. Resultado histórico de la suite `605 passed`.

Las cuatro migraciones registraron subida, bajada y nueva subida en PostgreSQL 16, con `alembic check` limpio.

- **35-P-06** · `POST /acceptance-cases/projects/{id}/acta` y `POST /project-docs/from-template`. El equipo revisa el borrador antes de publicarlo. Propuesta y cotización llevan montos y el colaborador no las ve.
- **35-P-08** · Las pruebas `test_menus_por_rol.py` y `test_modos_backend.py` cubren el grupo Ninja Dev.

## Pantallas de 35-P-03 y 35-P-05

Dentro de páginas que ya existían; sin rutas ni entradas de menú nuevas.

| Dónde | Qué |
|---|---|
| Panel · `/dashboard/support-tickets` | Filtro por tipo (incidencias, cambios); en cada fila, insignias de tipo, sistema y fase del cambio o garantía. Crear: tipo y sistema del cliente (obligatorio para un cambio). Detalle de un cambio (`components/tickets/solicitud-cambio.tsx`): estimar o reestimar (admin y colaborador), decisión del cliente con su motivo, convertir en tarea (solo admin: proyecto existente del cliente o nuevo, responsable del equipo) |
| Portal · `/portal/tickets` | «Pedir un cambio» sobre uno de sus sistemas; el cliente ve las horas y aprueba (`confirmApprove`) o rechaza (`askReason`, mínimo 5 caracteres). Las incidencias de un sistema en garantía muestran «En garantía hasta …». **Arreglo:** «Abiertos» pedía solo `open`; un ticket `in_progress` o `pending` (un cambio ya convertido) no salía en ninguna pestaña. Ahora se piden todos y se separan abiertos de `resolved`/`closed` |
| Panel · `/dashboard/projects/[id]` | Pestaña «Aceptación» (`components/uat/pruebas-aceptacion.tsx`): casos con pasos y resultado esperado; añadir, editar, corregir un observado (vuelve a pendiente), subir y bajar; quitar solo admin y no aprobados. Barra de progreso y aviso «Listo para el acta de conformidad» con `ready_for_signoff` |
| Portal · `/portal/projects/[id]` | El mismo componente en modo cliente: «Funciona» o «Observar» (nota de al menos 5 caracteres) según `can_decide`. Si el proyecto no tiene casos, la sección no aparece |

Evidencia (2026-11-25): `tsc` y `eslint` sin errores en los archivos tocados;
`next build --webpack` compila. Recorrido de extremo a extremo con un
Chromium propio sobre PostgreSQL 16 desechable y la API real: el cliente abre
el cambio, el colaborador estima 8 h, el cliente aprueba, el colaborador no ve
«Convertir», el admin lo convierte; el motivo de rechazo de 3 caracteres y la
observación de 2 se bloquean; el equipo añade y reordena un caso; el cliente
aprueba uno y observa otro; el «listo para acta» sale en panel y portal. A
390 px, seis pantallas sin scroll horizontal; ningún diálogo nativo.

### Límites registrados durante la prueba de pantallas del 2026-11-25

- `GET /support-tickets/` no filtra por `kind` ni por varios estados: el
  panel y el portal filtran en el cliente.
- Un cambio puede crearse sin `system_id`; la pantalla lo exige, la API no.
- Un colaborador no recibe los sistemas de un cliente con el que no trabaja:
  la insignia cae a «Sistema #id».

## Reglas de implementación

- Un PR por fila. El backend se fusiona antes que su pantalla.
- Las pantallas reutilizan el cliente API, las query keys y las alertas
  existentes; nunca `alert()` ni `window.confirm`.
- Nada de precios, tarifas ni datos de clientes reales en el repo: es público.

## 35-P-07 · Mantenimiento y primera respuesta

En **Sistemas → ficha del sistema → Mantenimiento y SLA**, elige el mes de atención. Cada sistema empieza sin acuerdos mensuales, aunque tenga un plan de construcción o una garantía. Cambiar de mes no duplica un contrato.

1. Confirma con el cliente el plan, horas incluidas, plazos, días sin atención y qué consume la bolsa. Esencial y Operativo tienen ejemplos editables solo bajo petición. Dedicado se completa desde cero.
2. Elige si las incidencias en garantía y los cambios descuentan horas. La garantía se contrasta con el día de apertura en Lima. La definición de cobertura se usa también al evaluar la primera respuesta.
3. En caso de exceso elige solicitar aprobación o reprogramar. Confirma el acuerdo con el mes a la vista. Cada modificación genera una versión y una entrada de auditoría. Una versión atrasada devuelve 409.
4. Vincula el ticket al sistema y una tarea al ticket. Anota el trabajo en esa tarea. El informe suma los minutos de la fecha trabajada en Lima, incluso para tickets anteriores. Se excluyen estimaciones, esperas sin registrar y órdenes sin una tarea vinculada.
5. Registra una respuesta del equipo al cliente. Cambiar el estado o dejar una nota privada no detiene el reloj. Se usa la primera respuesta, en horario de lunes a viernes de 9 a 17 h de Lima, descontando los días configurados. Si el plazo cruza de mes, incluye también las exclusiones del mes siguiente.
6. Revisa el detalle y descarga el CSV. Se evalúa el plazo en el mes de apertura y se consume saldo en el mes trabajado. Los cambios de acuerdo recalculan ese mes. La consulta es dinámica, no es una factura ni un cierre contable.

Solo administradores con acceso efectivo a Sistemas, Proyectos, Tareas y Tickets. Editar requiere escritura en Sistemas y un sistema no retirado. El portal no recibe las horas internas. El saldo mensual no se arrastra. No se envían notificaciones, no se aprueban gastos ni se modifican acuerdos de clientes al desplegar.

| Verificación | Resultado | Evidencia |
|---|---|---|
| Migraciones en PostgreSQL 16 temporal | Pasó | `Running upgrade 20261229_06 -> 20261229_07`, `Running downgrade 20261229_07 -> 20261229_06`, nueva subida y `No new upgrade operations detected.` |
| Calendario, acceso y regresiones del catálogo | Pasó | `54 passed, 3 warnings in 35.44s`. Comprobación de calendario adicional con zonas America/Lima, UTC y Europe/Madrid, 18 casos por proceso. |
| Chrome local con datos sintéticos | Pasó | `sla 1440 exceso 0`, `sla 390 exceso 0`, `CSV mantenimiento-1-2026-12.csv`, `OK mantenimiento` |
| Python global de Windows | Falló | `AssertionError: Status code 204 must not have a response body` en el FastAPI global. Se utilizó la imagen local con las dependencias del proyecto. |
| Carga de condiciones reales y facturación | No se ejecutó | Requieren acuerdos con cada cliente. |
