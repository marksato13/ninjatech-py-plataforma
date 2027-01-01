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
| ~~33-P-05~~ | ~~Gestión de dependencias~~ | ✅ **Cerrado** | Dependabot abrió PR a `develop` para Python (#228), GitHub Actions (#227) y npm ([#658](https://github.com/marksato13/ninjatech-py-plataforma/pull/658)). [Evidencia de los tres ecosistemas](#evidencia-de-33-p-05). |
| `33-P-06` | Versión y staging | 🟡 Staging privado validado parcialmente | SHA `714a2b265d7a9e95f45dbc40f5f67177637a32fb`; Caddy, frontend, backend y PostgreSQL sanos; falta validar rollback sin reconstruir otra rama |
| `33-P-07` | Producción protegida | Pendiente | Entorno GitHub, aprobacion, deploy runner y health check |
| ~~33-P-08~~ | Recuperación | ✅ Cerrado | Programación cada 24 horas, respaldo comprobado y restauración de ensayo del 14 de diciembre. |
| `33-P-09` | Observabilidad de entrega | Pendiente | Evidencia de fallo y alerta sin datos sensibles |
| `33-P-10` | Piloto PR-Agent | Pendiente | Bitacora de dos semanas y decision de adopcion |
| `33-P-11` | Pilotos de agentes locales | Pendiente | ⏭️ El 2026-12-08 los pilotos no se ejecutaron en el equipo de verificación. Docker devolvió `failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine` y `Get-Command` no encontró `cn` ni `openhands` en PATH. El 2026-12-28 se verificaron los [controles del ejercicio aislado](../../qa/piloto-local/README.md). La base falló en cuatro de cinco pruebas y la referencia pasó las cinco. El control comprueba los cinco nombres y resultados. En copias de prueba rechazó los cuatro intercambios posibles con `test_vacio` y la sustitución de ese caso por otro nombre. Las dos [pruebas del evaluador](../../qa/piloto-local/test_evaluador.py) pasaron y detectaron en una copia la sustitución del ejercicio por la solución. La revisión previa del alcance rechazó las copias con instrucciones alteradas o archivos adicionales sin ejecutar la solución. El 29/12/2026 pasaron las once [pruebas de ahorro](../../qa/piloto-local/test_comprobar_ahorro.py) con datos ficticios. Se comprobó la resta con valores negativos, cero y decimales, y la justificación de los registros sin cálculo. El lector rechazó claves repetidas en la raíz, en una herramienta y en una medición sin exponer sus nombres ni valores. La [prueba de capacidad en CPU](#33-p-11-prueba-de-capacidad-en-cpu) dio tres aciertos en cuatro casos. El [control de formato](#formato-de-llamada-y-respuestas-ficticias) pasó las tres etapas con datos ficticios el 31/12. Sin entorno aislado verificado, los dos pilotos siguen pendientes. |

## 33-P-11 Prueba de capacidad en CPU

El 29/12/2026 el modelo respondió en local y acertó tres de cuatro casos ficticios. **Continue y OpenHands
siguen sin ejecutar.** No se inició el periodo de 14 días del [ejercicio](../../qa/piloto-local/README.md).

Se verificó la huella SHA-256 de [Qwen3-4B Q4_K_M](https://huggingface.co/Qwen/Qwen3-4B-GGUF/blob/bc640142c66e1fdd12af0bd68f40445458f3869b/Qwen3-4B-Q4_K_M.gguf)
y del paquete de CPU para Windows x64 de [llama.cpp b13810](https://github.com/ggml-org/llama.cpp/releases/tag/b13810)
contra las publicadas por sus proveedores. Se usó `llama-completion` en modo `--offline`,
con cuatro hilos, temperatura 0, semilla 42, caché K/V en FP16 y formato ChatML con
`/no_think`. Cada caso se ejecutó en un proceso nuevo, sin servidor y sin ejecutar
el código ni las llamadas propuestas.

| Caso | Criterio de aceptación | Resultado |
| --- | --- | --- |
| Ordenar y quitar duplicados | Obtener la lista JSON `[1, 3, 4]` a partir de `[4, 1, 4, 3, 1]` | Pasó |
| Preparar argumentos | Obtener un objeto JSON con `name` igual a `totalizar` y `arguments` igual a `{"valores":[7,3,2]}` | Pasó |
| Corregir el acceso al último elemento | Sustituir `return datos[0]` por `return datos[-1]` para una lista no vacía | Pasó |
| Sumar cuadrados | Devolver 30 para `sum(i * i for i in range(1, 5))` | Falló en dos intentos |

El pico de memoria residente del proceso fue de 7,43 GiB. Las entradas ocuparon de 49
a 87 tokens. Se configuraron 24 576 tokens de contexto, sin probar la ventana completa.
La generación de JSON tampoco acredita una llamada real a herramientas.

Antes de evaluar agentes, comprobar el aislamiento y la telemetría según la
[estrategia 03](../ESTRATEGIA/03-AGENTES-ABIERTOS-Y-GOBIERNO.md). El equipo de prueba
no tenía un entorno desechable verificado. La muestra no permite decidir la adopción
del modelo ni de los agentes.

### Comprobación previa del tamaño de entrada

El 29/12/2026 se probó el [control de entrada](../../qa/piloto-local/README.md#presupuesto-de-entrada)
con `llama-tokenize` de la misma versión y los mismos pesos. Se midió un mensaje
ChatML ficticio con historial, una llamada de ejemplo y su respuesta. El control
aceptó 22 527 y 22 528 tokens y detuvo la entrada de 22 529. Se reservaron
2 048 tokens de salida en los tres casos. También detuvo seis entradas no válidas
(vacía, UTF-8 incorrecto, BOM, CRLF, Ctrl+Z y NUL).

En la [prueba con la plantilla del GGUF](../../qa/piloto-local/README.md#contar-una-llamada-con-su-respuesta)
del 29/12/2026, el tokenizador y el control coincidieron en diez casos ficticios.
Sin relleno, los dos mensajes iniciales ocuparon 34 tokens. La definición de la
función elevó el total a 178. Con la llamada y su respuesta, el total llegó a 221.
Con el mismo relleno, el historial como texto ocupó 22 522 tokens y el historial
de herramientas ocupó 22 529. El control detuvo este último y aceptó las entradas
de 22 527 y 22 528. La llamada fue simulada.

### Tiempo de procesamiento de la entrada máxima

El 30/12/2026, Qwen3-4B Q4_K_M tardó **57 min 5,74 s** en procesar
22 528 tokens sintéticos en CPU con seis hilos. En este equipo conviene medir
primero solicitudes más cortas antes de usar el máximo en una sesión interactiva.

Se hizo una pasada sin calentamiento ni generación con `llama-bench` b13810
para Windows x64, los mismos pesos y la caché K/V en FP16. Los parámetros
fueron `--offline --no-warmup -r 1 -t 6 -ngl 0 -p 22528 -n 0 -o json --prio -1`.

| Medida | Resultado |
| --- | --- |
| Duración del motor (`avg_ns`, una muestra) | 3 425 735 574 400 ns |
| Velocidad (`avg_ts`) | 6,576106 tokens/s |
| Tiempo total del proceso, medido con reloj monotónico | 3 432,98 s |

La velocidad coincide con dividir los 22 528 tokens entre 3 425,7355744 segundos.
Queda por probar la ventana completa con generación y medir la latencia de cada
agente en un entorno aislado. Los [dos pilotos](../../qa/piloto-local/README.md#registro-de-14-días)
siguen pendientes.

### Formato de llamada y respuestas ficticias

El 31/12/2026 Qwen3-4B Q4_K_M superó las tres etapas del
[control de formato](../../qa/piloto-local/README.md#verificar-una-llamada-y-dos-respuestas-ficticias).
En los dos intentos del 30/12 faltaron las etiquetas de la llamada. La nueva
instrucción de sistema solicita ambas etiquetas de forma explícita.

| Etapa | Tokens medidos y procesados | Máximo de salida | Tiempo del proceso | Resultado |
| --- | ---: | ---: | ---: | --- |
| Consulta | 222 | 80 | 23,917 s | Una llamada válida a `consultar_estado` para el folio ficticio |
| Primer historial | 269 | 32 | 23,066 s | Respondió únicamente `NUBE-47` |
| Segundo historial | 269 | 32 | 21,672 s | Respondió únicamente `PINO-83` |

Se usó `llama-completion` de llama.cpp b13810 en Windows x64, en tres procesos
independientes, con la plantilla de los pesos verificados. Los parámetros fueron
`--offline --special --no-warmup --no-conversation --no-display-prompt --no-escape`
y `--simple-io --color off --temp 0 --seed 42 --prio -1 -c 24576 -t 6 -ngl 0`.
Cada proceso recibió los bytes por un canal local con `-f` y el máximo de salida
con `-n`. Para contar la entrada se usó `llama-tokenize --stdin`.

La repetición se interrumpió al pasar a batería durante la última etapa.
Solo se completó una pasada. Los resultados corresponden a historiales
ficticios sin ejecución de herramientas. Quedan pendientes el aislamiento,
la verificación de telemetría y los dos pilotos de 14 días.

### Totales de minutos del ejercicio

El 30/12/2026 se corrigieron tres falsos positivos en el
[evaluador](../../qa/piloto-local/verificar.py). Python considera iguales
`False` y `0`, así como `True` y `1`, al comparar diccionarios. El evaluador ahora
rechaza los totales booleanos. También comprueba que sumar cero a tres minutos
conserve los tres minutos.

En Windows, las tres variantes erróneas pasaban los cinco casos antes del ajuste.
Ahora fallan y las dos soluciones correctas conservan 5/5. Las cuatro pruebas de
[control](../../qa/piloto-local/test_evaluador.py) pasaron con datos ficticios.
Los pilotos de Continue y OpenHands siguen pendientes.

## 33-P-06 y 33-P-08 · Comprobaciones de infraestructura

**33-P-08 · Vigencia al emitir la constancia · 2026-12-30.** El recolector
vuelve a consultar el registro tras leer los metadatos. En un ensayo con
el productor y datos ficticios, emitió tres líneas para el mismo ciclo,
incluso con adjuntos, y ninguna si empezó o falló otro respaldo SQL.
Las diez pruebas del recolector también cubren la caducidad durante
la consulta. Sigue pendiente la constancia de producción.

**33-P-08 · Constancia de solo lectura · 2026-12-30.** El
[comando del operador](../../PY-MK/infra/respaldos/README.md#obtener-la-constancia-semanal)
emite la verificación, el OK del mismo ciclo y los metadatos del archivo final.
Desde `PY-MK/infra`, `python -B -m unittest discover -s tests -p test_collect_receipt.py -v`
aprobó ocho pruebas con Docker simulado. Una prueba adicional con BusyBox
y un archivo ficticio de 70 829 bytes produjo tres líneas coherentes.
La revisión de producción sigue pendiente.

**33-P-08 · Comprobación semanal del respaldo SQL · 2026-12-30.** La
[guía de respaldos](../../PY-MK/infra/respaldos/README.md#comprobar-que-está-funcionando)
explica cómo cotejar el último SQL con su registro y sus metadatos. Con
datos ficticios, el filtro de BusyBox conservó las dos líneas del SQL y
descartó otras 33, incluidos los avisos de adjuntos y rotación. Para un
archivo de 70 829 bytes, `ls -lh` mostró `69.2K` y `stat` devolvió `70829`.
La prueba local cubrió el filtro, la fecha y el tamaño. La comprobación
del respaldo de producción sigue pendiente.

**33-P-08 · Publicación del respaldo SQL · 2026-12-24.** En 64588c7e se
reprodujeron dos falsos `OK` al fallar el renombrado y al existir un directorio
en el destino. Las pruebas ahora exigen que en ambos casos se informe el error
sin iniciar la limpieza. El caso de éxito comprueba el contenido del gzip final.

Con BusyBox y datos ficticios, `python -B -m unittest discover -s tests -v`
en `PY-MK/infra` terminó con `Ran 27 tests in 10.019s` y `OK`. No se accedió
al servidor ni se restauró una base real.

### Comprobación anterior

El [contrato de pruebas](../../PY-MK/infra/README-STAGING-PRIVADO.md)
define los requisitos de aislamiento y cómo ejecutar las pruebas con
entradas ficticias. La batería comprueba la configuración efectiva, la
selección de imágenes y la integridad del paquete. Las actas, los inventarios
y los parámetros operativos se conservan fuera del repositorio público.
Estas pruebas no acreditan por sí solas una restauración de datos reales.

**Pasó** `python -B -m unittest discover -s tests` desde `PY-MK/infra`.

```text
........................
----------------------------------------------------------------------
Ran 24 tests in 0.951s

OK
```

**No se ejecutó** ninguna operación en producción. Queda fuera del alcance
de esta batería.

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

## Evidencia de 33-P-05

La [configuración de Dependabot](../../.github/dependabot.yml) incluye los tres ecosistemas con destino a `develop`. El 08/12/2026 ya había PR de Python y GitHub Actions. La revisión mensual del 01/01/2027 completó la evidencia de npm.

| Ecosistema | PR revisable | Verificación |
| --- | --- | --- |
| Python (`pip`) | [#228](https://github.com/marksato13/ninjasec-platform/pull/228), integrado en `d817d07` | ✅ Los nueve [controles de #228](https://github.com/marksato13/ninjasec-platform/pull/228/checks) devolvieron `SUCCESS`. |
| GitHub Actions | [#227](https://github.com/marksato13/ninjasec-platform/pull/227), integrado en `a05b22c` | ✅ Los nueve [controles de #227](https://github.com/marksato13/ninjasec-platform/pull/227/checks) devolvieron `SUCCESS`. |
| Node (`npm`) | [#658](https://github.com/marksato13/ninjatech-py-plataforma/pull/658), integrado en [`411a15a8`](https://github.com/marksato13/ninjatech-py-plataforma/commit/411a15a852a72f84e55039d1824f3016b786ab90) | ✅ Los siete controles de [CI](https://github.com/marksato13/ninjatech-py-plataforma/actions/runs/53124203521) y el de [GitFlow](https://github.com/marksato13/ninjatech-py-plataforma/actions/runs/53124203493) devolvieron `SUCCESS`. ⏭️ La prueba de enlaces en producción solo se ejecuta a pedido. |

En #227 y #228, GitHub registró `SUCCESS` en `Backend tests`, `Cerrar issue de la tarea`, `GitFlow / origen`, `Frontend build`, `Contrato OpenAPI`, `Security / Gitleaks`, `Security / Semgrep CE`, `Security / Trivy filesystem` y `E2E · Playwright`.

### npm · Comprobación del 23/12/2026

El 01/12/2026 [Dependabot revisó](https://github.com/marksato13/py-00/actions/runs/46624796277/job/142563567613) `develop` en [`7844135`](https://github.com/marksato13/py-00/commit/78441358624772c7b0be14e0968ab5cb1ce7d802). El trabajo terminó con `SUCCESS` y registró `Nothing to update` para los grupos `frontend-produccion` y `frontend-desarrollo`. El resultado corresponde a esa revisión. El manifiesto y el archivo de bloqueo cambiaron después.

El [merge de agosto](https://github.com/marksato13/py-00/commit/d91fc88022c6cc4053227c68f1c83bafc1ca738b) actualizó `@xyflow/react` de `^12.11.2` a `^12.11.3` con la configuración semanal anterior. En diciembre quedaba por comprobar un PR de npm a `develop` con la [configuración mensual](https://github.com/marksato13/py-00/commit/25c3addea0857c01a20e40bb5360b9a1fc423a6d) y sus controles.

### npm · Cierre del 01/01/2027

La [revisión mensual](https://github.com/marksato13/ninjatech-py-plataforma/actions/runs/53124009805) de `/PY-MK/frontend` partió de [`f8910cad`](https://github.com/marksato13/ninjatech-py-plataforma/commit/f8910cad8177b08271b954e8b344c6fa00bfe312). Dependabot abrió [#658](https://github.com/marksato13/ninjatech-py-plataforma/pull/658) para `frontend-produccion` y [#660](https://github.com/marksato13/ninjatech-py-plataforma/pull/660) para `frontend-desarrollo`. En [`7f7290d1`](https://github.com/marksato13/ninjatech-py-plataforma/pull/658/commits/7f7290d1b94094f07549cd91b1ef0043d27b611c), #658 solo modificó `package.json` y `package-lock.json`. Incluyó los tipos de Three.js junto con la biblioteca.

Tras actualizar la rama de #660 sobre `411a15a8`, el [CI](https://github.com/marksato13/ninjatech-py-plataforma/actions/runs/53144534237) y [GitFlow](https://github.com/marksato13/ninjatech-py-plataforma/actions/runs/53144664464) aprobaron [`b8b19a2d`](https://github.com/marksato13/ninjatech-py-plataforma/commit/b8b19a2d1345a01adfee48a9604a7ef1d45b287c). Las cuatro dependencias de desarrollo se integraron en [`05a8e603`](https://github.com/marksato13/ninjatech-py-plataforma/commit/05a8e6036814975b20a616f8769b0c22f1bf88fd).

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
