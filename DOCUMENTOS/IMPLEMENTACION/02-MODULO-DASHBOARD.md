# Implementación — Módulo Dashboard Principal

> Basado en: `DOCUMENTOS/02-MODULO-DASHBOARD.md`  
> Fecha: Mayo 2026

---

## Antecedentes de Inicio en `develop` · 2026-12-14

| Componente | Evidencia en `PY-MK/frontend/src/components/dashboard/` |
|---|---|
| Inicio operativo sin datos de relleno | #34 (`e8eb283`) y #181 (`295b334`). `dashboard-shell.tsx` carga las fuentes del embudo y pide ocho eventos con `getAuditLogs(8)`. |
| Modos Ninja Sec y Ninja Dev | #43 (`18a1ed4`). `inicio/vista-linea.tsx` separa las vistas. El inicio incorpora alertas a la bandeja cuando `TELEMETRIA` está activa. |
| Campana de la barra superior | #291 (`56685ff`). `topbar.tsx` monta `NotificationCenter` de `alerts-widget.tsx`. La consulta periódica sirve de respaldo al WebSocket. |

## Checklist histórico de mayo de 2026

Las filas y notas de la versión anterior conservan la evidencia original. El inicio actual sustituyó las pestañas, los filtros globales, los enlaces de las barras de severidad y los datos simulados. La página de revisiones sigue aceptando `?severity=`.

| # | Requisito del documento | Estado | Archivos |
|---|------------------------|--------|----------|
| 1 | Barra de alertas críticas con `pulse-critical` | ✅ | `dashboard-shell.tsx` |
| 2 | Barra muestra licencias vencidas + tickets sin resolver | ✅ | `dashboard-shell.tsx` |
| 3 | KPI — Revisiones ejecutadas (%) | ✅ | `dashboard-shell.tsx` + `dashboard/router.py` |
| 4 | KPI — Hallazgos críticos abiertos | ✅ | `dashboard-shell.tsx` + `dashboard/router.py` |
| 5 | KPI — Tickets abiertos | ✅ | `dashboard-shell.tsx` + `dashboard/router.py` |
| 6 | KPI — Activos monitoreados | ✅ | `dashboard-shell.tsx` + `dashboard/router.py` |
| 7 | Accesos rápidos: Revisiones, Tickets, Clientes, Inventario | ✅ | `dashboard-widgets.tsx` (`QuickLinks` — 8 atajos) |
| 8 | Actividad reciente — últimas 5 del audit log | ✅ | `dashboard-shell.tsx` + `audit/router.py` |
| 9 | Panel de alertas detallado (severidad, mensaje, tipo, fecha) | ✅ | `dashboard-shell.tsx` |
| 10 | Filtro por cliente — recalcula todos los KPIs | ✅ | `dashboard-shell.tsx` + `dashboard/router.py` |
| 11 | Refrescar alertas manualmente | ✅ | `dashboard-shell.tsx` → `POST /alerts/refresh` |
| 12 | Sin websocket — refresh manual o recarga | ✅ | Auto-refresh opcional con polling cada 60s (toggle persistido) |
| 13 | Filtro por rango de fechas (date_from / date_to) | ✅ | `dashboard-shell.tsx` (inputs + clear button) |
| 14 | Dashboard tabbed con 5 vistas clasificadas | ✅ | `dashboard-shell.tsx` (`TabKey`) + `dashboard-widgets.tsx` |
| 15 | Vista Seguridad — Hallazgos críticos, MTTR, Score por cliente, Próximas revisiones, Top vulns | ✅ | `dashboard-widgets.tsx` (`SecurityView`) |
| 16 | Vista Comercial — Pipeline, conversión, fuentes de leads, nuevos clientes | ✅ | `dashboard-widgets.tsx` (`CommercialView`) |
| 17 | Vista Operaciones — Tickets, SLA, top colaboradores, categorías | ✅ | `dashboard-widgets.tsx` (`OperationsView`) |
| 18 | Vista Infraestructura — Integraciones health, dispositivos, uptime, licencias por vencer | ✅ | `dashboard-widgets.tsx` (`InfrastructureView`) |
| 19 | KPI cards con trend indicator (up/down + %) | ✅ | `dashboard-widgets.tsx` (`KpiCard` + `kpi-card__trend`) |
| 20 | Sparkline / mini-chart de tendencia 7 días | ✅ | `dashboard-widgets.tsx` (`SparkBar`) |
| 21 | Embudo de conversión visual | ✅ | `dashboard-widgets.tsx` (`.funnel` CSS) |
| 22 | Hallazgos por severidad clickeables → security-reviews?severity=X | ✅ | `dashboard-shell.tsx` + `SecurityView` (ProgressRow con `href`) |
| 23 | Fallback mock data cuando backend devuelve vacío | ✅ | `dashboard-widgets.tsx` (MOCK_* constants) + `dashboard-shell.tsx` (MOCK_ALERTS_FALLBACK, MOCK_AUDIT_FALLBACK) |
| 24 | Banner de alerta crítica reactivo (pulse) | ✅ | `dashboard-shell.tsx` (`.alert-banner.pulse-critical`) |

---

## Archivos de la versión anterior

### Frontend

| Archivo | Rol |
|---------|-----|
| `frontend/src/app/(admin)/dashboard/page.tsx` | Entry point — renderiza `<DashboardShell />` |
| `frontend/src/components/dashboard/dashboard-shell.tsx` | Componente principal — tabs, filtros, vista General, polling |
| `frontend/src/components/dashboard/dashboard-widgets.tsx` | Widgets reusables + 4 vistas (Security, Commercial, Operations, Infrastructure) + mocks |
| `frontend/src/app/globals.css` | Estilos de KPI cards, sparkbar, funnel, list-row, progress-row, severity-row, tabs |
| `frontend/src/lib/api/dashboard.ts` | `getDashboardSummary()` → `GET /dashboard/summary` |
| `frontend/src/lib/api/alerts.ts` | `getAlerts()` → `GET /alerts/active`, `refreshAlerts()` → `POST /alerts/refresh` |
| `frontend/src/lib/api/audit.ts` | `getAuditLogs(limit?)` → `GET /audit-logs/?limit=N` |
| `frontend/src/lib/query-keys.ts` | `QK.dashboardSummary`, `QK.alerts`, `QK.auditLogs(limit?)` |

### Backend

| Archivo | Rol |
|---------|-----|
| `backend/app/modules/dashboard/routers/router.py` | `GET /dashboard/summary` — calcula los 4 KPIs y filtros por cliente/fecha |
| `backend/app/modules/audit/routers/router.py` | `GET /audit-logs/?limit=N` — lista logs paginados, ordenados por `created_at DESC` |
| `backend/app/modules/alerts/routers/router.py` | `GET /alerts/active` y `POST /alerts/refresh` |
| `backend/app/modules/dashboard/schemas/dashboard.py` | `DashboardSummary`, `ReviewSummary`, `FindingSummary`, `TicketSummaryDash`, `InventorySummary` |

---

## Cambios de la sesión original

| Archivo | Cambio |
|---------|--------|
| `backend/app/modules/audit/routers/router.py` | Agregado `limit: int \| None` query param + `order_by(created_at.desc())` |
| `frontend/src/components/dashboard/dashboard-shell.tsx` | Reescrito: tabs General/Seguridad/Comercial/Operaciones/Infraestructura, auto-refresh con toggle persistido en `localStorage`, KPIs con `KpiCard`, fallback `MOCK_ALERTS_FALLBACK` + `MOCK_AUDIT_FALLBACK` |
| `frontend/src/components/dashboard/dashboard-widgets.tsx` (NUEVO) | `KpiCard`, `SparkBar`, `ProgressRow` (con `href?` para hacer clickeable), `ListRow`, 4 vistas tabbed, 10 constantes mock para que la UI siempre se vea funcional |
| `frontend/src/app/globals.css` | +250 líneas: `.dashboard-tabs`, `.kpi-card`, `.sparkbar`, `.funnel`, `.severity-row--link`, `.progress-row--link`, `.alert-banner`, `.collab-card`, `.quick-link`, `.spin-slow` |
| `frontend/src/lib/query-keys.ts` | `QK.auditLogs()` ahora acepta `limit?: number` para cachear por tamaño |

---

## Notas de la versión anterior

| # | Nota |
|---|------|
| N-01 | El documento menciona `/api/v1/collection/alerts` — el endpoint real es `/api/v1/alerts/active` (módulo `alerts`, no `collection`) |
| N-02 | `critical_open` en el backend cuenta critical + high abiertos (no solo critical). Es comportamiento más seguro que el documento describe |
| N-03 | El semáforo de colores (`kpiColor`) es: verde ≥ umbral peligro, amarillo ≥ umbral warn, rojo < warn — configurable por KPI |
| N-04 | `AuditLog.order_by(created_at.desc())` agregado en sesión anterior — antes venían en orden de inserción |
| N-05 | Auto-refresh: polling de TanStack Query con `refetchInterval: 60000` cuando el toggle está ON. La preferencia se guarda en `localStorage` con key `ninjasec_dashboard_autorefresh` para que se mantenga entre sesiones del navegador. Estado del toggle visible con `Zap` icon en verde (ON) o gris (OFF) |
| N-06 | Mock data fallback: si `alertsRaw.length === 0` se sustituye por `MOCK_ALERTS_FALLBACK`, idem con audit logs. Esto evita que el dashboard luzca "vacío" en demos/instalaciones nuevas y permite ver el diseño funcional. Cuando el backend devuelve datos reales, prevalecen |
| N-07 | El enlace del dashboard abre `/dashboard/security-reviews` con el filtro de severidad aplicado (ver `02-P-04`). |

---

## Pendientes

Los cierres de 02-P-01 y 02-P-03 corresponden al diseño anterior. La evolución posterior de 02-P-05 está documentada en [18-P-01](18-MODULO-ALERTAS.md). El antiguo control «Auto ON/OFF» ya no forma parte de la campana.

| # | Pendiente | Razón |
|---|-----------|-------|
| ~~02-P-01~~ | ~~Filtro por rango de fechas en el dashboard~~ | ✅ **Implementado** en sesión anterior (`date_from`/`date_to`) |
| ~~02-P-02~~ | ~~Refresh automático de alertas (polling)~~ | ✅ La versión anterior usaba el control «Auto ON/OFF». La campana actual usa WebSocket y consulta cada 60 segundos si el canal falla. Ver 02-P-05 y 18-P-01. |
| ~~02-P-03~~ | ~~Hallazgos por severidad sin link directo~~ | ✅ **Implementado**: cada fila/barra de severidad es un `<Link>` a `/dashboard/security-reviews?severity={sev}`. Aplica tanto en la vista General como en la vista Seguridad |
| ~~02-P-04~~ | ~~La página `/dashboard/security-reviews` debería leer `?severity=X` y aplicar filtro al cargar~~ | ✅ **Implementado** en `security-reviews/page.tsx`: `useSearchParams` bajo `Suspense` aplica solo severidades válidas y muestra revisiones con al menos un hallazgo de ese nivel. El filtro lo aplica el servidor (`GET /security-reviews/?severity=`, con un `EXISTS` tras el recorte por organización y rol), en una sola consulta; probado en `tests/test_revisiones_filtro_severidad.py`. El selector usa `router.replace` y «Todas las severidades» elimina solo ese parámetro. |
| ~~02-P-05~~ | ~~WebSocket / push real-time para alertas críticas (en vez de polling 60s)~~ | ✅ **Resuelto 2026-08-09**: `GET /api/v1/alerts/ws?token=...` (auth por query param, no hay header en el handshake) recalcula alertas cada 12s server-side y solo empuja si el conjunto cambió (firma sin `created_at`, para no emitir de más). Aislado por `organization_id` del token, igual que `/alerts/active` — se refactorizó la lógica común a `compute_active_alerts()`. Frontend: `lib/hooks/use-alerts-socket.ts`, con reconexión automática y fallback transparente al polling existente si no conecta (timeout 5s) o se corta — el toggle "Auto ON/OFF" sigue siendo el único control. Verificado en `tests/test_alerts_websocket.py`: token inválido cierra la conexión, admin recibe alertas reales por el socket, aislamiento cross-tenant (otra organización no ve nada). **Cambio 2026-11-30:** la autenticación va en el primer mensaje (`{"type":"auth","token":"..."}`, plazo de 5 s, cierre 4401) y usa la misma validación que las rutas HTTP. |
| ~~02-P-06~~ | ~~13 avisos por llamadas síncronas a `setState` en `useEffect`~~ | ✅ Resuelto | Los arreglos ya están integrados: auditoría (#111), alertas (#112), documentos del portal (#161) y los últimos avisos (#210). Verificado el 2026-12-02 sobre `4c53e0e`: `eslint src --rule 'react-hooks/set-state-in-effect:error' --max-warnings=0 -f stylish` y `tsc --noEmit -p .` terminaron sin salida (código 0). La regla sigue en `warn` en la configuración; CI no admite avisos. |
| ~~02-P-07~~ | ~~Unificar la navegación, los controles y las tarjetas del panel y el portal~~ | ✅ Implementado y verificado localmente el 2026-12-14. [Alcance y evidencia](#02-p-07--sistema-de-diseño). Pendiente de publicación. |
| ~~02-P-08~~ | ~~Inicio por perfil, metas e indicadores filtrados~~ | ✅ Validación local con datos sintéticos. [Evidencia de Inicio](#inicio-por-perfil). |
| ~~02-P-09~~ | ~~Navegación del equipo por tarea y perfil~~ | ✅ [Pruebas de navegación](#menú-del-equipo-por-tarea) con los cinco perfiles y las rutas originales. |

## Inicio por perfil

**02-P-08 · 14 de diciembre de 2026.** [Alcance y reglas de cálculo](../PLANIFICACION/02-MODULO-DASHBOARD.md). Esta evidencia corresponde a la rama de trabajo. La ampliación de [Cloud e Infra](../PLANIFICACION/LINEAS-CLOUD-INFRA.md) sigue en planificación.

- [Página de Inicio](../../PY-MK/frontend/src/app/%28admin%29/dashboard/page.tsx) y [vistas de gestión](../../PY-MK/frontend/src/components/dashboard/inicio/gestion.ts). Se verifica primero la identidad y se cruzan menús, módulos y familias permitidas. Carnalito entra a Mi trabajo.
- [Metas](../../PY-MK/backend/app/modules/dashboard/routers/goals.py). Tabla `dashboard_goals` en la revisión `20261221_12`. GET y PUT de `/dashboard-goals` operan sobre la persona de la sesión. El umbral se puede quitar enviando `null`. Los cambios quedan auditados.
- [Permisos y recuentos](../../PY-MK/backend/tests/test_dashboard_goals.py), [filtros por línea](../../PY-MK/frontend/tests/dashboard-filters.mjs), [gestión](../../PY-MK/frontend/tests/inicio-gestion.mjs), [vistas personales](../../PY-MK/frontend/tests/inicio-personal.mjs) y [Reportes](../../PY-MK/frontend/tests/inicio-reportes.mjs).

### Evidencia local

Escenario sintético de control. Un cliente activo de dos, tres proyectos abiertos en distintos estados y tres tickets por resolver de cinco. Dos de esos tickets son urgentes. El carnalito tiene dos tareas abiertas de tres propias. La cuarta, de otra persona, no aparece. Un proyecto del aliado tiene una entrega propia y una compartida por otro aliado. Solo la primera cuenta para su meta.

Chrome aislado con Playwright, API FastAPI vía TestClient y SQLite desechable. Se comprobó la vista de cada perfil, la ausencia de navegación y consultas internas para roles externos, el cambio de vista de Dirección, las metas al recargar, la redirección desde `/dashboard` al portal correspondiente y el ancho de la página en ambos tamaños.

```text
Perfil: super_admin OK identidad, permisos, meta, recarga, 1440 y 390
Perfil: admin OK identidad, permisos, meta, recarga, 1440 y 390
Perfil: collaborator OK identidad, permisos, meta, recarga, 1440 y 390
Perfil: client OK identidad, permisos, meta, recarga, 1440 y 390
Perfil: partner OK identidad, permisos, meta, recarga, 1440 y 390
Perfil: solo-dev OK identidad, permisos, meta, recarga, 1440 y 390
Perfil: solo-sec OK identidad, permisos, meta, recarga, 1440 y 390
1 passed, 2 warnings in 40.43s
```

| Puerta | Resultado |
| --- | --- |
| ✅ API, permisos por línea y listados | `214 passed, 10 warnings in 168.98s (0:02:48)` |
| ✅ Reportes y accesos tras exigir la familia correspondiente | `66 passed, 2 warnings in 18.66s`. Es una repetición parcial, no se suma al total. |
| ✅ Revisión del índice | `no leaks found` (Gitleaks) y `Ran 5 tests in 0.012s` (documentación). |
| ✅ Frontend | `ℹ tests 187` · `ℹ pass 187` · `ℹ fail 0` · `ℹ skipped 0` |
| ✅ ESLint | `node node_modules/eslint/bin/eslint.js . --max-warnings 0`, salida vacía, código 0. |
| ✅ Compilación con webpack y caché de disco temporalmente deshabilitada | `✓ Compiled successfully in 28.5s` · `Finished TypeScript in 46s ...` · `✓ Generating static pages using 13 workers (65/65) in 4.2s` |
| ✅ Metas y esquema local | `8 passed, 1 skipped, 2 warnings in 10.13s`. Incluye creación y reversión aisladas de la tabla de metas en SQLite. |
| ⏭️ PostgreSQL local | Falta una base vacía desechable declarada para el ensayo completo de Alembic. |
| ⏭️ Producción | Este cambio se presenta para revisión. No se aplicaron migraciones ni escrituras reales. |

En la primera pasada se encontraron `403` al guardar la meta del aliado, `desborde (390, 3)` en el portal y `AssertionError: ('clients', 'service_families', [])` en la proyección de solo nombres. Se ajustaron la ruta de metas propias, la posición de la etiqueta para lectores de pantalla y el campo de familias cuando falta permiso. Se mantuvo el contrato del listado restringido.

## 02-P-07 — Sistema de diseño

**Estado al 2026-12-14** · Implementado en la rama de trabajo. La validación corresponde al entorno local.

| Área | Criterio verificado y archivos en `PY-MK/frontend/src/` |
|---|---|
| Panel y portal | `components/dashboard/app-header.tsx`, `user-menu.tsx` y `use-sidebar.ts` comparten encabezado de 64 px, ruta de navegación, menú de cuenta y preferencia de barra lateral. En móvil, Escape cierra el menú. |
| Controles | `app/globals.css` y `components/ui/` centralizan Inter local, colores por tema, foco visible, movimiento reducido, iconos, botones, campos y modales. El avatar usa la fotografía disponible o hasta dos iniciales. |
| Directorios | Usuarios, clientes y carnalitos comparten la ficha de persona. La tabla de usuarios admite búsqueda, filtros, ordenamiento y páginas de 12 filas. La selección masiva se limita a la página visible y la eliminación mantiene la confirmación estricta. |
| Servicios y soluciones | `components/ui/service-card.tsx` muestra el resumen, el precio y los detalles en el panel y el portal. Se separan las acciones administrativas de la solicitud de cotización. `components/soluciones/dialogos.tsx` incorpora búsqueda en listas extensas. |
| Reportes e inventario | `components/ui/report-card.tsx` y `stat-card.tsx` distinguen los ceros confirmados, la información ausente, la carga y los errores. Las descargas indican formato y progreso. |

La ficha de colaborador puede incluir una fotografía. Las consultas de usuario y perfil que alimentan la barra superior solo proporcionan los datos necesarios para las iniciales. El catálogo conserva las operaciones de alta y baja que ofrece la API.

### Verificación local

Comandos ejecutados desde `PY-MK/frontend/`. Los resultados de la suite general incluyen las ocho pruebas de diseño.

| Puerta | Estado | Evidencia |
|---|---|---|
| TypeScript | ✅ Pasó | `node node_modules/typescript/bin/tsc --noEmit --incremental false` terminó sin salida, código 0. |
| ESLint | ✅ Pasó | `node node_modules/eslint/bin/eslint.js . --max-warnings 0` y la repetición sobre `tests/design-system.mjs` terminaron sin salida, código 0. |
| Componentes y estilos | ✅ Pasó | Salida de `node --test --test-isolation=none tests/design-system.mjs` debajo. |
| Suite del frontend | ✅ Pasó | Salida final de `node --test --test-isolation=none "tests/*.mjs"` debajo. Node emitió el aviso `MODULE_TYPELESS_PACKAGE_JSON` en `src/lib/editorial-highlights.ts`. |
| Compilación local | ✅ Pasó | El agente principal compiló la aplicación. La evidencia de la compilación final se registra en [12-P-21, módulo Proyectos](12-MODULO-PROYECTOS.md). |
| Matriz de Chrome | ✅ Pasó | El agente principal comprobó nueve vistas en nueve anchos con datos sintéticos. Se incluye la salida de la ejecución. |
| Publicación | ⏭️ No se ejecutó | La rama sigue pendiente de revisión e integración. |

**Componentes y estilos**

```text
✔ Avatar limita las iniciales a dos y admite fotografía (15.9545ms)
✔ Button conserva su texto y bloquea envíos al cargar (1.3423ms)
✔ UserCard diferencia una cuenta sin accesos de una fecha disponible (5.6601ms)
✔ ServiceCard no duplica descripciones ni ofrece administrar sin permiso (6.5112ms)
✔ ReportCard distingue cero, información no disponible, error y carga (5.6235ms)
✔ Pagination oculta el control innecesario y respeta los límites (2.2627ms)
✔ Modal expone rol de diálogo, título y cierre con nombre (3.4615ms)
✔ PostCSS procesa el sistema de diseño y sus módulos (37.2464ms)
ℹ tests 8
ℹ suites 0
ℹ pass 8
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 866.9467
```

**Suite del frontend**

```text
ℹ tests 125
ℹ suites 0
ℹ pass 125
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 10119.8424
```

**Chrome con datos sintéticos**

Se revisaron Inicio, Proyectos, Ideas de proyecto, Centro de mando, Usuarios, Carnalitos, Servicios, Soluciones y Reportes en anchos de 320, 375, 390, 480, 768, 1024, 1280, 1440 y 1920 px. La matriz se limita a esas vistas del panel.

```text
{'checked': 81, 'expected': 81, 'github_get': 2, 'phase_writes': 0, 'failures': 0, 'seconds': 26.7}
```

### Segunda pasada móvil de 02-P-07 · 2026-12-14

El recorrido ampliado incluyó las rutas de entrada del dashboard y portal con datos de prueba, tres detalles de administración y un detalle del portal. La primera pasada detectó cuatro desbordes a 320 px. La cápsula de telemetría permaneció apagada, por lo que en sus tres rutas se midió la página 404 esperada.

```text
MATRIZ 265 OBSERVACIONES 4
[('/dashboard/hardening', 320, {'html': 18, 'body': 18, 'main': 18}), ('/dashboard/integrations', 320, {'html': 18, 'body': 18, 'main': 18}), ('/dashboard/soc-report', 320, {'html': 18, 'body': 18, 'main': 18}), ('/portal/projects/3', 320, {'.workspace-content': 5})]
```

✅ La página 404 y las fichas de equipo ahora se adaptan al ancho disponible. En NetDoctor los filtros se apilan, en Clientes se acortó la pista de búsqueda y en SGSI hay una lista de pasos hasta 920 px. El mapa sigue disponible en escritorio. Prueba dirigida a 320 px de las cuatro rutas afectadas, Clientes, NetDoctor y SGSI con teclado.

```text
✓ Compiled successfully in 8.9s
Finished TypeScript in 12.4s ...
✓ Generating static pages using 13 workers (65/65) in 3.0s
VENDOR {'x': 25, 'y': 276.09375, 'width': 270, 'height': 42}
PASOS 8
SGSI teclado OK
MATRIZ 7 OBSERVACIONES 0
```

✅ Recorrido complementario de 12-P-21 y 12-P-14 en Chrome. En una base desechable se convirtió una idea desde el formulario, se contrastó la vista de otro administrador y se comprobó la sincronización explícita local antes de abrir el seguimiento como cliente.

```text
IDEA_NUEVA_UI=OK CONVERSION_UI=OK RESPONSABLES=1 REPOSITORIOS=1
RESUMEN_SIN_DESCRIPCION=OK
SYNC_LOCAL 200
CLIENTE_DESARROLLO_24=OK
CLIENTE_LOCAL=OK CALENDARIO=OK LIMA_10:30-11:00
```

## Menú del equipo por tarea

**02-P-09 · 14 de diciembre de 2026.** [Criterios y estructura](../PLANIFICACION/02-MODULO-DASHBOARD.md#02-p-09--menú-del-equipo-por-tarea). Validación local en la rama de navegación.

La barra de administración inicia con Resumen y Mis tareas. El carnalito encuentra Mi trabajo y sus propias órdenes. Comercial ofrece Cartera, Catálogo y Solicitudes y cotizaciones, con cada enlace sujeto a su permiso. Ideas pasa a Proyectos y trabajo, y Revisiones a Ninja Sec. El editor reúne opciones intercaladas bajo un encabezado único y conserva controles independientes por rol.

Se aplicó Frontend Design para separar rótulos de enlaces, revelar el grupo del detalle y señalar un único destino actual con contraste, borde y `aria-current`. Webapp Testing comprobó el componente en Chrome aislado. Queda parcial [34-P-02](34-MODOS-NINJA-SEC-Y-NINJA-DEV.md) porque el vínculo de cada familia con su sección aún se define en la barra.

### Evidencia local

✅ En `PY-MK/frontend` se ejecutó `node --test --test-isolation=none tests/sidebar.mjs tests/inicio-gestion.mjs tests/inicio-personal.mjs tests/comercial-accesos.mjs tests/avisos-ordenes.mjs`. [Las siete pruebas nuevas](../../PY-MK/frontend/tests/sidebar.mjs) cubren grupos, roles, sesión anterior, filtros, destinos de detalle, modo compacto y configuración.

```text
ℹ tests 38
ℹ suites 0
ℹ pass 38
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 6773.9148
```

✅ ESLint con cero advertencias en los componentes modificados y el archivo de pruebas. Diagnósticos sintácticos y semánticos de TypeScript en memoria para `sidebar.tsx`, `topbar.tsx` y `settings/menus/page.tsx`. Comparación del registro de personal con `a10698d` por ruta, audiencias, opciones fijas y cápsulas.

```text
ESLINT_EXIT=0
TS archivos=3 errores=0
RUTAS=34 CAMBIOS_DE_AUDIENCIA_FIJAS_O_CAPSULA=0
```

✅ Backend con Python 3.12.13, SQLite de prueba y `pytest -q -p no:cacheprovider --assert=plain --tb=short` sobre `test_menu_por_linea.py`, `test_navegacion_registro.py`, `test_menus_por_rol.py` y `test_modos_backend.py`. Las advertencias son deprecaciones de Starlette. El intento inicial con Python 3.14 global falló al importar la aplicación con `AssertionError: Status code 204 must not have a response body`. Se repitió con las dependencias del proyecto.

```text
======================= 50 passed, 7 warnings in 18.75s =======================
```

✅ Playwright en Chrome aislado con marcado estático del componente, CSS del panel y un menú sintético. En cada tamaño se comprobó el enlace activo de una cotización, el ancho, el foco de teclado y el nombre de la opción en modo compacto.

```text
320 light abierta OK
320 dark abierta OK
390 light abierta OK
390 dark abierta OK
1366 light abierta OK
1366 light compacta OK
1366 dark abierta OK
1366 dark compacta OK
```

⏭️ Esta prueba de componente no cubre la aplicación hidratada con sesión real. La compilación completa y las verificaciones de seguridad corresponden al CI del PR. Producción fuera del alcance de este cambio.

## Menú agrupado

**DIS-01 · 24 de diciembre de 2026.** El super admin pasa de 31 a 19 opciones. Las pantallas que se usan juntas comparten opción y se recorren con pestañas; el reparto está en [Menús por rol](../ESTRATEGIA/12-MENUS-POR-ROL.md#una-opción-varias-pantallas). No cambian direcciones, permisos ni datos.

- Inicio deja de repetir el menú y la elección de línea, que queda en la barra superior.
- Revisiones queda como consulta con la telemetría apagada: cada una exige una consola del cliente. Las evaluaciones nuevas se crean como encargo de auditoría.
- El 25 de diciembre se añade [Cobros](COMERCIAL.md#cobros--25-de-diciembre-de-2026) en Comercial: el super admin queda en 20 opciones.

✅ `npm test`: 463 de 463. TypeScript y ESLint sin avisos. ✅ `test_menus_por_rol.py`, `test_menu_por_linea.py` y `test_navegacion_registro.py`: 51 de 51.

✅ Chrome con PostgreSQL y datos de demostración, con super admin, admin y colaborador: sin respuestas de error, y sin desbordes a 390 px en las 21 rutas agrupadas del super admin.

⏭️ No se ejecutó la suite completa del servidor en local: la corre el CI.
