# Implementacion - Plataforma de entrega segura y automatizacion asistida

> Basado en: `PLANIFICACION/33-PLATAFORMA-ENTREGA-Y-AUTOMATIZACION.md`
> Creado: 2026-08-23. Ningun workflow, runner o agente se activa con este documento.

## Checklist

| ID | Requisito | Estado | Evidencia esperada |
|---|---|---|---|
| ~~33-P-01~~ | ~~Inventario y CI base~~ | ✅ **Cerrado** | `.github/workflows/ci.yml:3-7,39-88` ejecuta `pytest` y el build de frontend en PR. Commit `f00c35f`; PR verde documentada `32688994382`. |
| ~~33-P-02~~ | ~~Calidad y determinismo~~ | ✅ **Cerrado** | Python 3.12 y **Node 24 LTS** (antes Node 20, cambio `df5b9ba`); dependencias directas fijadas en `PY-MK/backend/requirements.txt:1-21` (`dfcd79a`), `npm ci` con `package-lock.json`, lint, tests y build en `.github/workflows/ci.yml:39-88`. PR verde histórica `32688994382`. |
| ~~33-P-03~~ | ~~Gate de secretos~~ | ✅ **Cerrado** | Gitleaks bloqueante en `.github/workflows/security.yml:12-24`, llamado desde `.github/workflows/ci.yml:253-255`. Política de falsos positivos y revisión de exclusiones en `DOCUMENTOS/ESTRATEGIA/01-CI-Y-CONTROLES-DE-PR.md:46,83-85,124`. Commit `f00c35f`; PR verde documentada `32688994382`. |
| ~~33-P-04~~ | ~~SAST y supply chain~~ | ✅ **Cerrado** | Semgrep CE falla ante hallazgos de las reglas locales y Trivy bloquea `HIGH,CRITICAL` (`.github/workflows/security.yml:26-59`). Commit `f00c35f`; PR verde documentada `32688994382`. |
| `33-P-05` | Gestión de dependencias | 🟡 Parcial · npm pendiente | Dependabot abrió PR para Python y GitHub Actions. Falta acreditar un PR de npm para el frontend. |
| `33-P-06` | Versión y staging | 🟡 Reversión probada en laboratorio local | Staging privado con salud verificada en `714a2b2`. Ensayo local de ida y vuelta `6361f99 → 3a5e9bf → 6361f99` sin compilación intermedia. Falta repetirlo en staging persistente con artefactos de CI. |
| `33-P-07` | Producción protegida | Pendiente | Entorno GitHub, aprobacion, deploy runner y health check |
| ~~33-P-08~~ | Recuperación | ✅ Cerrado | Respaldo SQL cada 24 horas y restauración del 14 de diciembre. El 21 de diciembre se ensayó también la recuperación de adjuntos sintéticos en local. La copia programada cubre solo la BD. |
| `33-P-09` | Observabilidad de entrega | Pendiente | Evidencia de fallo y alerta sin datos sensibles |
| `33-P-10` | Piloto PR-Agent | Pendiente | Bitacora de dos semanas y decision de adopcion |
| `33-P-11` | Pilotos de agentes locales | Pendiente | ⏭️ El 2026-12-08 los pilotos no se ejecutaron en el equipo de verificación. Docker devolvió `failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine` y `Get-Command` no encontró `cn` ni `openhands` en PATH. |

## 33-P-06 y 33-P-08 · Staging privado y recuperación de adjuntos · 2026-12-21

El [procedimiento reproducible](../../PY-MK/infra/README-STAGING-PRIVADO.md)
separa la verificación de Compose sin arranque del ensayo en Docker local.
El laboratorio usa recursos nuevos por ejecución. No lee `.env`, no publica
puertos y no utiliza claves de servicios externos.

**Pasó** la batería de aislamiento, selección por digest, consistencia de
documentos, rutas y paquetes alterados. En `PY-MK/infra` se ejecutó
`python -B -m unittest discover -s tests`.

```text
.................................
----------------------------------------------------------------------
Ran 33 tests in 5.242s

OK
```

**Pasó** la restauración independiente de PostgreSQL 16 y cuatro archivos
en otro proyecto Compose. El proceso detuvo al escritor, verificó la copia
en memoria y cotejó las versiones vigentes e históricas. Las consultas del
router usan actores ficticios para `admin` y `super_admin` en dos
organizaciones. Se probaron las restricciones por organización, sin iniciar
sesión con cuentas reales.

```text
Migración 20261222_14
Permisos del router {'organizaciones': 2, 'roles': 2, 'descargas': 4, 'descargas_ajenas_404': 4, 'historiales_ajenos_404': 4}
Corte guardado 350347
Restauración previa en base nueva OK
Iniciando backend
Permisos del router {'organizaciones': 2, 'roles': 2, 'descargas': 4, 'descargas_ajenas_404': 4, 'historiales_ajenos_404': 4}
```

**Falló** el primer arranque de cuatro servicios durante la compilación del
frontend (`timed out after 240 seconds`). Se retiró el entorno y se separó
la preparación de imágenes del ensayo.

**Pasó** la repetición del ciclo completo con las imágenes ya construidas.
Se ejecutó `python -B -X utf8 ensayo_staging.py 6361f99 3a5e9bf 20261222_14`.
Las dos versiones comparten la misma revisión de Alembic. El laboratorio
comprueba las etiquetas de origen y los identificadores de los contenedores
en cada fase. Los IDs siguientes corresponden a esta compilación local.

| Versión | Revisión de Git | Imagen del backend | Imagen del frontend |
|---|---|---|---|
| Anterior y reversión | `6361f996081fce468c973f0b11596f24cf428ae3` | `sha256:ec9edf15a3247ade96966cf67ae6becc895a0dbaeb6d8f6b5e33e000ec299913` | `sha256:3bdf7069c6be99104b8d64b5d133716b6bf71260f1fac08b7e1b68dd67986329` |
| Candidata | `3a5e9bf23c7969b9aaec6470eb5278bb90f6afc1` | `sha256:0fe902dbffa2146fe182cc2b9d20c24ca9cabee5dde0a102eabe1d11f4e53a7d` | `sha256:f1598967337106a3a466142f1dde6cba56c6d1f9619678d0ba0bb3b343db8dbe` |

Extracto de salida de la ejecución local, con los cuatro servicios aislados.

```text
Anterior 6361f99: imágenes verificadas, esquema 20261222_14, HTTPS /health /login /api/v1/auth/google/config e interno /health 200
Corte verificado: PostgreSQL + 4 archivos de 2 organizaciones
Retirado ntqa-8949b7a52623d5bb338e
Laboratorio ntqa-7dbb868caa2f99c3bb14
Iniciando postgres
Iniciando los cuatro servicios
Candidata 3a5e9bf: imágenes verificadas, esquema 20261222_14, HTTPS /health /login /api/v1/auth/google/config e interno /health 200
Permisos del router {'organizaciones': 2, 'roles': 2, 'descargas': 4, 'descargas_ajenas_404': 4, 'historiales_ajenos_404': 4}
Candidata: 4/4 archivos y vínculos íntegros en 52.8 s
Iniciando los cuatro servicios
Reversión 6361f99: imágenes verificadas, esquema 20261222_14, HTTPS /health /login /api/v1/auth/google/config e interno /health 200
Permisos del router {'organizaciones': 2, 'roles': 2, 'descargas': 4, 'descargas_ajenas_404': 4, 'historiales_ajenos_404': 4}
Reversión: 4/4 archivos y vínculos íntegros en 43.9 s
Retirado ntqa-7dbb868caa2f99c3bb14
OK: A → B → A sin reconstrucción ni publicación de puertos
```

Los 52,8 s incluyen restauración, arranque y validaciones de la candidata.
Los 43,9 s incluyen selección, arranque y comprobaciones de la versión
anterior sobre los mismos volúmenes. Son tiempos de esta muestra. Para cerrar
`33-P-06` queda repetir el ciclo en staging privado persistente con las
imágenes aprobadas por CI y conservar la evidencia de sus digests.

**No se ejecutó** ninguna operación contra la VM, las identidades, los
adjuntos ni la BD de producción. El respaldo programado de SQL conserva su
alcance anterior. El paquete conjunto es efímero y exclusivo de QA.

## 33-P-02 · Pruebas del frontend en integración continua · 2026-12-13

- [x] Ejecutar `npm test` en `PY-MK/frontend` después de ESLint y antes de compilar. El paso **Probar el frontend** usa las dependencias del mismo job y Node 24. El patrón explícito `tests/*.mjs` incluye las pruebas de tareas, documentos, GitHub, buzón, liquidaciones y portada.
- [x] Detener el job si no hay archivos de prueba o si falla una prueba. Playwright conserva su job separado en `qa`. No cambian los permisos, los eventos ni los despliegues.

❌ Antes del cambio, la configuración de frontend pasaba de lint a build. Se reprodujo el riesgo de usar la detección implícita de Node sin indicar el patrón de los archivos.

```text
ℹ tests 0
ℹ pass 0
ℹ fail 0
ℹ duration_ms 309.6335
AUTODISCOVERY_EXIT=0
```

✅ Se extrajo el paso del YAML y se ejecutó en Git Bash con Node 24 sobre copias aisladas. El directorio sin archivos y la prueba fallida se rechazaron como se esperaba. La copia que incluye los cambios de #387 y #388 pasó las 35 pruebas sin desactivar el aislamiento. Extracto de la ejecución.

```text
FLUJO=lint -> npm test -> build
SCRIPT=node --test "tests/*.mjs"
SIN ARCHIVOS
::error::No se encontraron pruebas en PY-MK/frontend/tests/*.mjs
EXIT=1
PRUEBA FALLIDA
    code: 'ERR_ASSERTION',
EXIT=1
FALLO_SIMULADO_DETECTADO=1
ARBOL=36964b4ae2407cc217e01e4a41792e20d79dbf7f
ℹ tests 35
ℹ suites 0
ℹ pass 35
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 3130.3528
EXIT=0
PUERTA_CI_EXIT=0
```

⏭️ Sin ejecución local en Linux. La ejecución de Ubuntu se comprueba en el paso **Probar el frontend** de GitHub Actions del PR. Los controles negativos se hicieron solo en copias locales para no introducir fallos deliberados en GitHub.

## Evidencia parcial de 33-P-05 · 2026-12-08

La [configuración de Dependabot](../../.github/dependabot.yml) incluye los tres ecosistemas con destino a `develop`. La consulta de PR de `app/dependabot` en todos los estados devolvió los dos siguientes.

| Ecosistema | PR revisable | Verificación |
| --- | --- | --- |
| Python (`pip`) | [#228](https://github.com/marksato13/ninjasec-platform/pull/228), integrado en `d817d07` | ✅ Los nueve [controles de #228](https://github.com/marksato13/ninjasec-platform/pull/228/checks) devolvieron `SUCCESS`. |
| GitHub Actions | [#227](https://github.com/marksato13/ninjasec-platform/pull/227), integrado en `a05b22c` | ✅ Los nueve [controles de #227](https://github.com/marksato13/ninjasec-platform/pull/227/checks) devolvieron `SUCCESS`. |
| Node (`npm`) | Pendiente para `/PY-MK/frontend` | ⏭️ No se verificaron controles de un PR de npm porque la consulta no devolvió ninguno. |

En ambos PR, GitHub registró `SUCCESS` en `Backend tests`, `Cerrar issue de la tarea`, `GitFlow / origen`, `Frontend build`, `Contrato OpenAPI`, `Security / Gitleaks`, `Security / Semgrep CE`, `Security / Trivy filesystem` y `E2E · Playwright`.

## Reglas de implementacion

- Cada accion de GitHub se fija a un SHA revisado al momento de crear el workflow.
- Ningun workflow de PR recibe secretos de produccion ni usa un runner de despliegue.
- Los agentes no reciben permisos para mergear, desplegar, administrar secretos o ejecutar acciones de infraestructura.
- Todo cambio de despliegue incluye su rollback y evidencia de health check.
- Un pendiente se marca completado solo con archivo, linea o URL de ejecucion verificable.

## Evidencia histórica del entorno de entrega

- 2026-08-23: `git diff --check` se ejecuta sin errores de espacios.
- 2026-08-23: CI, Security, Dependabot y la base de staging se versionaron. Los workflows usan acciones fijadas a SHA y el job backend conserva PostgreSQL efimero para Alembic.
- 2026-08-24: ejecucion manual verde de CI: https://github.com/marksato13/ninjasec-platform/actions/runs/32688714219. Pasaron backend tests, frontend build, Gitleaks, Semgrep CE y Trivy filesystem.
- 2026-08-24: la primera ejecucion de Trivy detecto dependencias vulnerables y procesos `root` en ambas imagenes. Se actualizaron `PyJWT`, `python-multipart` y Next.js a versiones corregidas; los Dockerfiles ahora ejecutan con usuarios sin privilegios. Trivy quedo verde en la ejecucion verificada.
- 2026-08-24: ejecucion de pull request verde: https://github.com/marksato13/ninjasec-platform/actions/runs/32688994382. Valida `33-P-01` a `33-P-04` con dependencias Python fijadas, `npm ci`, build, Gitleaks, Semgrep CE y Trivy.
- 2026-08-24: el overlay de staging elimina HTTP, HTTP/3 y el puerto de PostgreSQL; usa nombres, red y volumenes exclusivos, certificados locales e integraciones externas vacias. `docker compose config --quiet` y las aserciones de aislamiento pasan localmente sin leer ningun archivo de entorno.
- 2026-08-24: `m4rk` arranco el proyecto Compose `ninjasec-staging` desde el SHA de `main` `714a2b265d7a9e95f45dbc40f5f67177637a32fb`, validado por CI. Caddy, frontend, backend y PostgreSQL quedaron sanos; `GET /health`, `/login` y el healthcheck interno del backend respondieron HTTP 200. PostgreSQL no publica puertos en el host, el acceso HTTPS se limita al origen administrativo aprobado y las tablas de usuarios, clientes, organizaciones e integraciones quedaron vacias. Seed, Google, Redis, AbuseIPDB, VirusTotal y GreyNoise permanecieron deshabilitados. No se mostraron secretos ni se habilitaron runner, Tunnel, CD, backup o restauracion.
- No se activaron workflows, runners, agentes, despliegues ni servicios de pago.

### 2026-12-13 · Preparación de la publicación de Ninja Tech

Evidencia parcial de `33-P-07` y `33-P-08`. Mark autorizó la publicación a través
de un PR de `develop` a `main`. Codex verificó cada integración y la recuperación.
La conciliación conserva los dos historiales de la portada de #363 y #364.
El código de la aplicación queda en el estado probado de #407. El retiro de
`/solucion` proviene de #358, ya integrado en `develop`.

| PR | Commit revisado | CI del PR | Commit de develop | CI posterior |
| --- | --- | --- | --- | --- |
| #403 | `dc2f2e9ad0` | 8/8 SUCCESS | `19632c247d` | [success](https://github.com/marksato13/ninjasec-platform/actions/runs/49192115051) |
| #404 | `66b2e9e09d` | 8/8 SUCCESS | `9885154688` | [success](https://github.com/marksato13/ninjasec-platform/actions/runs/49198317513) |
| #405 | `be9a3ca9bc` | 8/8 SUCCESS | `a24627d6fa` | [success](https://github.com/marksato13/ninjasec-platform/actions/runs/49200173358) |
| #406 | `6a6a779205` | 8/8 SUCCESS | `145e85084f` | [success](https://github.com/marksato13/ninjasec-platform/actions/runs/49202013180) |
| #407 | `c71b87cb00` | 8/8 SUCCESS | `1a4444c731` | [success](https://github.com/marksato13/ninjasec-platform/actions/runs/49203822522) |

En cada push se ejecutaron seis controles. El contrato OpenAPI se omitió por
su condición de ejecución exclusiva en PR. GitFlow comprueba el origen en PR.

Restauración de prueba en PostgreSQL temporal aislado, sin modificar la base activa.
Salida de la comprobación de revisión y recuentos agregados

```text
GZIP_VERIFICADO=/respaldos/ninjasec-20261213-214132.sql.gz
RESTAURACION_AISLADA=OK REVISION=20261221_04 TABLAS_USUARIOS_PROYECTOS=COINCIDEN
RED=none
```

No se ejecutó el ensayo adicional de migraciones sobre la copia restaurada.
La revisión automática de permisos se quedó sin créditos. Esta evidencia
no acredita un despliegue ni cierra las puertas de producción.

## 33-P-12 · Inventario y planificación vigentes · 2026-12-14

Mantenimiento del tablero, fuera del cálculo de entregables. Se contrastaron los planes con `develop` en `5ec0a0f`. Se incorporó la ficha de implementación 34 y se separaron los planes de los resultados comprobados. Se retiraron del orden de trabajo las tandas vencidas, fechas académicas y propuestas ya entregadas. Los cierres y los enlaces al corte anterior conservan la trazabilidad.

El recuento usa identificadores locales a cada módulo. Los huecos 12-P-13 y 22-P-05 carecen de fila propia y no se rellenan. En el corte original previo a integrar los cambios 410–412, el estado de 20-P-05 distinguía la API existente de la pantalla en revisión. El inventario vigente se recalcula desde las tablas de implementación.

✅ Comprobación con Python, recuento independiente por módulo y revisión de rutas locales en el cambio

```text
python -X utf8 -B -m unittest discover -s DOCUMENTOS -p test_avance.py
.....
----------------------------------------------------------------------
Ran 5 tests in 0.007s

OK
python -X utf8 -B DOCUMENTOS/actualizar_avance.py --check
MODULOS=37 TOTAL=263 CERRADOS=191 ABIERTOS=72 FALTA=27,4 %
independiente 263 191 72
discrepancias []
FICHAS_MD 63 ENLACES 305 SIN_DESTINO 0
DIFF_EXIT=0
```

❌ En el primer intento, Windows denegó el directorio temporal de una prueba con `PermissionError: [WinError 5] Acceso denegado`. Se repitió la suite completa en un entorno temporal autorizado con el resultado registrado arriba.

⏭️ No se ejecutó la aplicación ni se cambió producción desde la rama documental. Las pruebas funcionales de etiquetas y umbrales están en sus respectivos borradores.

### Revisión del orden de trabajo · 2026-12-16

[Prioridades](../ROADMAP.md) contrastadas con las fichas de [avance](00-BACKLOG-GLOBAL.md) y `origin/develop` en `982cc83`. Se retiraron de la cola activa `20-P-03`, `34-P-02`, `34-P-05`, `36-P-08` y `37-P-09`. Los cambios #463–465 ya pertenecen a este corte. Los borradores #466–468 quedan fuera del recuento. El resumen manual de alertas mantiene abierto `18-P-06`. La designación del representante de [#317](12-MODULO-PROYECTOS.md) sigue pendiente del cliente.

El [inventario automático #115](https://github.com/marksato13/py-00/issues/115) corresponde a `d2e8d3b`. El [cambio #368](https://github.com/marksato13/py-00/pull/368) eliminó la asignación que originaba F841 y mantuvo [la consulta del ticket](../../PY-MK/backend/app/modules/support_tickets/services/ticket_service.py#L354). Ver [la ficha 07](07-MODULO-TICKETS.md). Los dos avisos por `Titulo` son falsos positivos. JSX utiliza la etiqueta elegida en [Ventanas](../../PY-MK/frontend/src/components/work-windows/work-windows-board.tsx#L210) y en [la vista de error](../../PY-MK/frontend/src/components/ui/error-vista.tsx#L13).

✅ Pasó la comprobación documental de este corte.

```text
python -B -X utf8 DOCUMENTOS/actualizar_avance.py --check
MODULOS=37 TOTAL=275 CERRADOS=222 ABIERTOS=53 FALTA=19,3 %
FICHAS_MD=2 ENLACES_LOCALES=50 SIN_DESTINO=0
```

⏭️ No se ejecutaron la aplicación ni el despliegue por tratarse de documentación. La revisión de #115 fue por lectura de código. Ruff no está instalado.

## 33-P-08 · Restauración de ensayo del 14 de diciembre

Para incorporar el resumen administrativo de proyectos se verificó un respaldo lógico nuevo de la base activa. Se comprobó su integridad y se restauró en PostgreSQL aislado, sin red, con datos temporales. Se verificaron las tablas del buzón y Alianzas. Sobre la copia se ensayó la columna opcional de la revisión siguiente y se revirtió la transacción. No se exponen registros ni ubicaciones privadas.

✅ Restauración y ensayo de la columna

```text
RESTAURACION_OK 20261221_08 TABLAS=true
RED=none
BEGIN
ALTER TABLE
ENSAYO_COLUMNA=240 NULO=YES
ROLLBACK
```

⏭️ El ensayo manual no certifica la programación de copias automáticas. La comprobación de la versión desplegada es posterior a la promoción a `main`.

## Pruebas de equipo, documentos y trazabilidad

14 de diciembre de 2026. [GitHub del equipo](https://github.com/marksato13/ninjasec-platform/pull/417) · [Versiones](https://github.com/marksato13/ninjasec-platform/pull/418) · [Tareas y evidencia](https://github.com/marksato13/ninjasec-platform/pull/419). Los controles de GitHub en cada PR muestran el resultado de cada revisión.

### Recuperación y compatibilidad de datos

✅ `33-P-08`. Salida del programador y del ensayo sobre una copia nueva restaurada en PostgreSQL aislado. Se probaron las revisiones 10 y 11 dentro de una transacción revertida. El ensayo comprobó los valores iniciales y la conservación de las tareas previas.

```text
intervalo: 24 horas
verificado: ninjasec-20261214-034001.sql.gz
RESTAURACION_OK 20261221_09 TABLAS=true
RED=none
ESQUEMA=20261221_11
VERSION_INICIAL=true
TAREAS_INTACTAS=true
ROLLBACK
```

### Verificación del candidato

❌ Primer CI de Documentos y de Trazabilidad. La tabla de historial faltaba en dos inventarios. La revisión `04604ce` incorpora la herencia de visibilidad desde el documento y la clasificación de los datos del proyecto.

```text
FAILED tests/test_empezar_de_cero.py::test_toda_tabla_esta_clasificada - AssertionError
FAILED tests/test_filtro_por_linea.py::test_toda_tabla_tiene_exactamente_una_regla - AssertionError
2 failed, 1513 passed, 62 warnings in 234.87s
2 failed, 1514 passed, 62 warnings in 287.47s
```

✅ Repetición local en SQLite temporal. Se probó además que cerrar y reasignar simultáneamente deje al responsable final en la bitácora.

```text
56 passed, 3 warnings in 40.99s
95 passed, 5 warnings in 80.23s (0:01:20)
```

✅ Pruebas de frontend, ESLint y compilación local con webpack.

```text
ℹ tests 158
ℹ pass 158
ℹ fail 0
ℹ skipped 0
TEST=0 LINT=0
✓ Generating static pages using 13 workers (65/65) in 2.9s
```

❌ Primer recorrido de Documentos en Chrome. Faltaban relaciones en el proyecto ficticio. Se corrigió la preparación de la prueba.

```text
playwright._impl._errors.TimeoutError: Locator.click: Timeout 6500ms exceeded.
- waiting for locator(".tab-list").get_by_role("button", name="Documentos", exact=True)
```

✅ Chrome con Playwright y respuestas de API simuladas. Centro de mando, Documentos y navegación entre tareas y evidencia, en ese orden.

```text
390 gestión | dos padres #44 + subtareas | Tab=5 | filtros=4 | sin asignar OK | parcial, 403 y reintento OK | desborde=0 | escrituras=0
390 sin gestión | solo personal | llamadas al equipo=0
390 gestión sin permiso de tareas | ambos paneles ocultos | llamadas=0
1440 gestión | dos padres #44 + subtareas | Tab=5 | filtros=4 | sin asignar OK | parcial, 403 y reintento OK | desborde=0 | escrituras=0
1440 sin gestión | solo personal | llamadas al equipo=0
1440 gestión sin permiso de tareas | ambos paneles ocultos | llamadas=0
OK 390 client/read historial=0 cambios_simulados=0 desborde=0
OK 390 admin/read historial=1 cambios_simulados=0 desborde=0
OK 390 admin/write historial=1 cambios_simulados=2 desborde=0
OK 1440 client/read historial=0 cambios_simulados=0 desborde=0
OK 1440 admin/read historial=1 cambios_simulados=0 desborde=0
OK 1440 admin/write historial=1 cambios_simulados=2 desborde=0
OK 1440 write mocked PUT 3 errors 0
OK 1440 read mocked PUT 0 errors 0
OK 390 write mocked PUT 3 errors 0
OK 390 read mocked PUT 0 errors 0
```

⏭️ No se crearon tareas de prueba, aprobaciones ni documentos en producción. Las operaciones de escritura se prueban con datos sintéticos. La integración con GitHub de un usuario depende de su cuenta, cada concesión y el estado del repositorio.

## 33-P-02 · Prueba de aislamiento del portal · 2026-12-14

El [caso de Playwright](../../qa/e2e/portal/aislamiento.spec.ts) exige dos organizaciones distintas y una ficha propia en cada lista. Cada cuenta lee su ficha con 200. Las consultas cruzadas devuelven 404 en los dos sentidos. Una respuesta vacía, inválida o sin permisos ya no permite omitir la prueba.

Cada caso del CI prepara su segunda empresa en el Compose efímero mediante [una fixture externa al backend](../../qa/fixtures/portal_ci.py). El reintento crea otra identidad y las credenciales temporales solo viajan por entrada estándar al proceso local. No altera la semilla compartida. Fuera de CI el modo predeterminado exige una segunda empresa ya configurada, sin crearla. El modo de preparación solo corresponde a un Compose de QA desechable con siembra activa, `NINJASEC_BASE_URL=http://localhost:3018` y `NINJASEC_QA_DISPOSABLE=1`.

❌ El control de tipos inicial señaló `e2e/dashboard/carnalitos.spec.ts(35,3): error TS2322`. Se corrigió el tipo del resultado de `storageState()` en vez de ocultar el error con una conversión a `never`.

✅ `npm run typecheck` sin diagnósticos, descubrimiento de Playwright y verificación local de la fixture con dos perfiles ficticios y la API en SQLite aislada. Se verificó también el rechazo sin marca de QA.

```text
> tsc --noEmit -p tsconfig.json
Total: 4 tests in 1 file
2 passed, 2 warnings in 11.03s
```

⏭️ No se levantó Docker local por espacio limitado. La ejecución completa de Playwright contra el Compose desechable corresponde al CI del PR. No se usa la base publicada.

✅ La [comprobación final del portal](../../qa/e2e/soporte/control-portal.ts) del CI exige los dos casos etiquetados y aprobados en el primer intento. En las consultas de administración se acredita primero el acceso propio y un 401 deja de contar como denegación válida. Se probaron cinco variantes sin servicios externos y se repitieron las dos pruebas de API con las rutas administrativas.

```text
pass EXIT=0
skip EXIT=1
absent EXIT=1
other EXIT=1
fail EXIT=1
2 passed, 2 warnings in 13.44s
```
