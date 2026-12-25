# Implementación — Módulo Integraciones Open Source y Mini-SOAR

> [Plan y alcance](../PLANIFICACION/30-MODULO-INTEGRACIONES-OPENSOURCE.md) · Creado el 2026-08-05 · Revisado el 2026-12-24.

**P1, P2 y P3 parciales.** A P1 le falta un conector real. A P2 le falta comprobarse con eventos reales. P4 cubre la reputación de IP. Las integraciones, el informe SOC y la puntuación por host dependen de la [cápsula de telemetría](../../PY-MK/backend/app/core/features.py). Los conectores simulados generan ejemplos. El [informe](../../PY-MK/frontend/src/app/%28admin%29/dashboard/soc-report/page.tsx) advierte que esos resultados no deben entregarse al cliente. P6 sigue sujeta a la puerta de seguridad.

---

## 🟡 P1 — Esquema común y conector Wazuh simulado

| # | Requisito | Estado | Notas |
|---|-----------|--------|-------|
| 1 | Modelo `SecurityEvent` (esquema común) | ✅ | Tabla [`security_events`](../../PY-MK/backend/app/db/models/security_event.py), una fila por evento |
| 2 | Migración Alembic + índices por `occurred_at` y `client_id` | ✅ | `20261224_02`. Solo crea la tabla. Las muestras anteriores no se convierten |
| 3 | Original conservado | ✅ | Sigue en `CollectionSnapshot.raw_payload`. Cada evento apunta a su muestra con `snapshot_id`, sin copiarla |
| 4 | Conector Wazuh (API REST, solo lectura) | 🟡 | **Simulado**, mismo criterio que pfSense/FortiGate (`simulate_connector_test`) — no hay llamada HTTP real a un Wazuh Manager todavía. Ver nota abajo |
| 5 | Credenciales cifradas en reposo | ✅ | Se escriben en la ficha de la consola y ninguna ruta las devuelve. Las cifra `CREDENTIALS_KEYS`, que vive solo en el servidor; sin ella no se guardan. Cambiar la dirección de la consola las borra. Los conectores simulados aún no las usan |
| 6 | `GET /security-events/` con filtros | ✅ | Cliente, consola, equipo, fuente, tipo, severidad y días, con paginación. Personal interno; el colaborador, solo sus clientes asignados |
| 7 | Recolección manual bajo demanda | ✅ | `POST /integrations/{id}/collect` ya existe y ya soporta `wazuh` como `connector_type` |
| 8 | Vista de eventos con filtros por fuente, tipo y severidad | ✅ | [Eventos de seguridad](../../PY-MK/frontend/src/app/%28admin%29/dashboard/integrations/eventos/page.tsx), desde Integraciones. Marca los datos de ejemplo |
| 9 | **Política de retención configurable** | ✅ | `SECURITY_EVENT_RETENTION_DAYS`, 90 por defecto y 0 sin límite. Se aplica al recoger datos y deja registro de auditoría. No borra las muestras originales |

### Esquema normalizado (ECS-lite) — issue #61, resuelto 2026-08-09

**El problema real que se resolvió**: pfSense y FortiGate ya tenían `normalized_payload`, pero con formatos completamente distintos entre sí (`{"uptime_status":...}` vs `{"threat_events":...}`) — no había ninguna clave en común, imposible correlacionar eventos entre fuentes.

**La solución**: las tres fuentes (pfSense, FortiGate, Wazuh) ahora devuelven la misma envoltura en `normalized_payload`:
```json
{"events": [{"@timestamp": "...", "event": {"category": "...", "severity": "..."}, "source": {"ip": "..."}, "rule": {"description": "..."}, "extra": {...}}]}
```
Subconjunto real de Elastic Common Schema (ECS) — de ahí "ECS-lite". Lo que no encaja en ECS (ej. `active_vpn_sessions`, `rule_id`) queda en `extra`, sin perderse.

**De la muestra a la tabla (24/12/2026)**: al recoger datos, [`security_events.py`](../../PY-MK/backend/app/modules/collection/services/security_events.py) guarda una fila por evento.

- Un evento cuenta como simulado salvo que el conector diga lo contrario.
- Una severidad desconocida se guarda como media, para no darla por leve.
- El equipo se busca por nombre de agente y luego por IP, solo entre los del mismo cliente. Si hay dos candidatos, no se elige ninguno.
- Antes de conectar una consola real hace falta un identificador externo del evento, para que recoger dos veces no lo duplique.

La [vista de integraciones](../../PY-MK/frontend/src/app/%28admin%29/dashboard/integrations/page.tsx) identifica los conectores simulados de pfSense, FortiGate y Wazuh.

**Verificado**: `pytest` completo en verde (175 tests, 1 skip, incluye 4 casos nuevos en `test_integration_connectors.py`: conector alcanzable, conector no soportado, las tres fuentes comparten el mismo esquema, Wazuh genera dispositivo + evento crítico). Smoke test manual end-to-end vía curl: crear integración Wazuh → `POST /collect` → dispositivo `wazuh-manager` creado automáticamente.

## 🟡 P2 — Normalización y correlación

| # | Requisito | Estado |
|---|-----------|--------|
| 10 | Mapeo de severidad Wazuh → escala propia | ✅ Según la [guía oficial de migración](https://github.com/wazuh/wazuh/blob/main/docs/guide/migration/rules-4x-to-5x.md): 0–3 info, 4–6 baja, 7–9 media, 10–13 alta, 14–16 crítica |
| 11 | Correlación evento → `device_id` por IP o hostname | ✅ |
| 12 | Correlación evento → cliente | ✅ |
| 13 | Dashboard de eventos con series temporales | ✅ `GET /security-events/summary`, por día de Lima, hasta 90 días |
| 14 | Top N reglas disparadas | ✅ Las cinco más repetidas, con los mismos filtros |

## 🟡 P3 — Informe ejecutivo ("SOC as a report") — parcial (issue #63)

| # | Requisito | Estado | Notas |
|---|-----------|--------|-------|
| 15 | PDF con traducción a lenguaje no técnico | ✅ | `modules/health_score/services/soc_report_pdf.py` — número grande + semáforo + narrativa en español llano, sin jerga técnica |
| 16 | Índice de "salud de seguridad" para gerencia | ✅ | `HealthScoreService.compute()` — parte de 100 y resta puntos por 4 señales reales ya construidas en la plataforma (hallazgos abiertos, hardening incumplido, hosts de alto riesgo, CVEs de alta explotabilidad), cada una con tope de deducción documentado. `GET /health-score?client_id=` + página `/dashboard/soc-report` |
| 17 | Envío programado por correo (cron nocturno) | ⏳ | No implementado — requiere infraestructura de envío de correo, fuera de alcance de esta fase |
| 18 | Consolidación multi-sede en un solo informe | ⏳ | El índice es por cliente, no agrega múltiples sedes en un solo número todavía |
| 19 | Vista para rol `client` | ⏳ | Hoy el endpoint exige rol staff (`super_admin`/`admin`/`collaborator`); una vista de solo lectura para `client` queda pendiente |

### Fórmula del índice (documentada, no una caja negra)

Parte de 100. Cuatro deducciones, cada una con un tope máximo para que ninguna señal por sí sola hunda el score:

| Señal | Peso por severidad | Tope |
|---|---|---|
| Hallazgos de revisiones abiertos (`open`/`in_progress`) | crítico=15, alto=10, medio=5, bajo=2 | 30 |
| Reglas de hardening que fallan (31-P1) | crítico=15, alto=10, medio=5, bajo=2 | 40 |
| Hosts de alto riesgo, `composite_score` ≥ 70 (30-P4) | 5 por host | 20 |
| CVEs con EPSS ≥ 0.5 (32-P1) | 3 por CVE | 10 |

Semáforo: **≥80 Saludable** (verde) · **60-79 Con observaciones** (ámbar) · **<60 Requiere atención** (rojo).

**Verificado**: 204 tests pasan (1 skip, 5 casos nuevos, incluyendo el caso honesto de que un cliente sin ninguna integración configurada arrastra el gap base de hardening — no tener firewall ni SIEM integrado es en sí mismo una brecha real, no un bug del cálculo). Smoke test manual vía `curl` con los datos de hardening disponibles en esa verificación. `npx tsc --noEmit` sin errores; build de producción real confirma la ruta `/dashboard/soc-report` (2.87 kB).

## ✅ P4 — Reputación de IPs (#62, 2026-08-09)

| # | Requisito | Estado | Notas |
|---|-----------|--------|-------|
| 20 | Modelo `IpReputation` | ✅ | `db/models/ip_reputation.py` → `IpReputationCache(ip_address, source, score, category, checked_at)`, único por `(ip_address, source)` |
| 21 | Conector AbuseIPDB (respetando el límite gratuito) | ✅ | Más VirusTotal y GreyNoise (los tres mencionados en la propuesta original) — `services/reputation.py`. Sin API key configurada, degrada a un score simulado determinista (mismo hash → mismo score) en vez de fallar |
| 22 | Cálculo de `risk_score` combinado | ✅ | `composite_score = round(0.6 × externo + 0.4 × interno)`; interno = suma de pesos por severidad de eventos ECS-lite (30-P1) con tope en 100 |
| 23 | Priorización de alertas por score | ✅ | `GET /risk-scoring/hosts?client_id=` devuelve los hosts ordenados descendente por `composite_score`; panel "Prioridad de hosts" en `/dashboard/risks` |
| 24 | Caché para no agotar la cuota de API | ✅ | TTL de 24h por `(ip, source)` en `IpReputationCache` — verificado con test que confirma que una segunda consulta no duplica ni vuelve a llamar a la fuente externa |

**Fuente de datos internos**: reutiliza los eventos ECS-lite de `CollectionSnapshot` (30-P1) — agrupa por `source.ip` y pondera por `event.severity` (crítico=40, alto=25, medio=10, bajo=3, tope 100).

**Verificado**: 180 tests pasan (1 skip, incluye 4 casos nuevos: cálculo combinado, hosts sin IP se ignoran, caché no se duplica, aislamiento entre organizaciones); migración `20260809_09_ip_reputation.py` verificada con `alembic upgrade head` sobre Postgres limpio; smoke test manual vía curl con datos del conector simulado de Wazuh; `npx tsc --noEmit` sin errores.

## ⏳ P5 — Motor de playbooks (sin ejecución automática)

| # | Requisito | Estado |
|---|-----------|--------|
| 25 | Modelos `SoarPlaybook` y `SoarExecution` | ⏳ |
| 26 | **`requires_approval = true` por defecto** | ⏳ 🔴 |
| 27 | Playbook "ticket por evento crítico" | ⏳ |
| 28 | Playbook "escalamiento de vulnerabilidad" | ⏳ |
| 29 | Bandeja de ejecuciones pendientes de aprobación | ⏳ |
| 30 | Registro completo en audit log | ⏳ 🔴 |
| 31 | **Modo simulación (dry run)** | ⏳ 🔴 |

## ⏳ P6 — Puente Wazuh ↔ pfSense 🔴

| # | Requisito | Estado | Notas |
|---|-----------|--------|-------|
| 32 | Acción `block_ip_pfsense` vía API | ⏳ | 🔴 |
| 33 | **Lista blanca verificada por cliente** | ⏳ 🔴 | IP pública, VPN, rangos de gestión |
| 34 | **Bloqueos con caducidad automática** | ⏳ 🔴 | Nunca permanentes |
| 35 | **Botón de reversión inmediata** | ⏳ 🔴 | Siempre accesible |
| 36 | Aprobación humana obligatoria hasta acumular historial | ⏳ 🔴 | |
| 37 | Autorización escrita del cliente | ⏳ 🔴 | |

## ⏳ P7 — Conectores adicionales

| # | Requisito | Estado |
|---|-----------|--------|
| 38 | Suricata (alertas IDS/IPS) | ⏳ |
| 39 | OpenVAS / Nessus Essentials (CVE) | ⏳ |
| 40 | NVD (base pública de CVEs) | ⏳ |

---

## Dependencias

| Depende de | Estado |
|---|---|
| 04 Integraciones | ✅ — se extiende su modelo |
| 07 Tickets | ✅ — destino de eventos críticos |
| 18 Alertas | ✅ — fuente adicional |
| 24 Cumplimiento | ⏳ — evidencia A.8.16 |
| 25 Riesgos | ⏳ — eventos recurrentes elevan probabilidad |

---

## ⚠️ Puerta de seguridad antes de P6

**P6 es la funcionalidad de mayor riesgo de toda la plataforma.** Una regla mal disparada deja al cliente sin servicio; una lista blanca mal configurada lo deja fuera de su propia red.

Los 6 requisitos marcados 🔴 en P6 son **innegociables**. Si no se pueden garantizar, **el módulo se queda en P5** — recomendación sin ejecución — y sigue aportando casi todo el valor.

Un falso positivo que tumba la red del cliente cuesta más que todo lo que aporta la automatización.

---

## Referencias de laboratorio

La planificación original identificó estos entornos de prueba. Su disponibilidad actual queda sin verificar.

| Lab | Aporte al módulo |
|---|---|
| FASE 2.6 — Suricata IDS/IPS + DVWA | Genera eventos reales para probar el conector Suricata (P7) |
| pfSense operativo con API | Entorno de pruebas para P6 sin tocar un cliente real |
| VM `ninjasec-web` con Docker | Puede alojar el Wazuh manager del laboratorio |
