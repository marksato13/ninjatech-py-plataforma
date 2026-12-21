# Ninja Tech · Orden de trabajo

[Avance y pendientes por módulo](IMPLEMENTACION/00-BACKLOG-GLOBAL.md) · [Requisitos](PLANIFICACION/README.md) · [Entrega segura](FLUJOS/FLUJO-ENTREGA-SEGURA.md)

**Revisión documental del 21 de diciembre de 2026.** Consultar el [tablero generado](IMPLEMENTACION/00-BACKLOG-GLOBAL.md) para las cifras y la ficha de cada módulo para sus criterios. El porcentaje mide compromisos documentados. La disponibilidad y validación por entorno se acreditan por separado.

Referencia de código · [versión #510](https://github.com/marksato13/py-00/pull/510) · [Mapa de módulos y cambios](ARQUITECTURA/MODULOS-Y-CAMBIOS.md) · [Evidencia histórica de la versión #481](https://github.com/marksato13/py-00/actions/runs/49922251818).

## 1. Continuar desde la versión publicada

| Integrado | Trabajo siguiente |
| --- | --- |
| [#466 · Incidencias del Excel](https://github.com/marksato13/py-00/pull/466) | En [36-P-07](IMPLEMENTACION/36-MODULO-ORDENES-DE-TRABAJO.md) queda cotejar el libro definitivo con la vista previa y autorizar la carga real. |
| [#467 · Tema por línea](https://github.com/marksato13/py-00/pull/467) | En [34-P-03](IMPLEMENTACION/34-MODOS-NINJA-SEC-Y-NINJA-DEV.md) queda decidir el modo inicial del colaborador. Conservar la visibilidad de sus proyectos asignados. |
| [#468 · Tareas de GitHub](https://github.com/marksato13/py-00/pull/468) | Mantener los casos de regresión de paginación, duplicados y lectura parcial para conservar el último avance válido. |
| [Auditorías](IMPLEMENTACION/26-MODULO-AUDITORIAS-COBIT.md), [SGSI](IMPLEMENTACION/24-MODULO-CUMPLIMIENTO-SGSI.md) y [Arquitectura](IMPLEMENTACION/27-MODULO-ARQUITECTURA-EMPRESARIAL.md) | Programa de auditoría y sincronización tecnológica ya cuentan con evidencia. Siguen 26-P3 (hallazgos), 24-P2 (ciclo de evidencias, permisos y verificación) y 27-P3 (editor visual). Mantener las regresiones de acceso. |
| [#478 · Renovación de equipos](https://github.com/marksato13/py-00/pull/478) | La asociación persistente y el informe ya figuran cerrados. Seguir con [29-P6](IMPLEMENTACION/29-MODULO-CATALOGO-EQUIPOS.md) y su dependencia de NetDoctor. |

## 2. Resolver las decisiones que condicionan el trabajo

| Decisión | Próximo paso |
| --- | --- |
| Representante del piloto | Confirmar con el cliente a quién se designa. [12-P-10](IMPLEMENTACION/12-MODULO-PROYECTOS.md) acredita que [#321](https://github.com/marksato13/py-00/pull/321) resolvió el control por etapa de [#317](https://github.com/marksato13/py-00/issues/317). El piloto requiere esa designación. |
| Avisos por correo | [#465](https://github.com/marksato13/py-00/pull/465) permite preparar y copiar un resumen manual por línea. Para [18-P-06](IMPLEMENTACION/18-MODULO-ALERTAS.md), quedan destinatarios, autorización de envío y reintentos sin duplicados. Postulaciones ya permite elegir si se notifica al cambiar el estado. [#472](https://github.com/marksato13/py-00/pull/472). |
| Indicadores de Inicio | Para [34-P-04](IMPLEMENTACION/34-MODOS-NINJA-SEC-Y-NINJA-DEV.md), acordar qué se cuenta como vulnerabilidad y hasta cuándo es vigente. Luego cotejar el total con el detalle por cliente. Evaluar [Cloud e Infra](PLANIFICACION/LINEAS-CLOUD-INFRA.md) con las líneas existentes y permisos por línea. |
| Costos y servicio | [35-P-04 y 35-P-07](IMPLEMENTACION/35-NINJA-DEV-OPERACION-Y-CLIENTES.md) requieren tarifas aprobadas para estimar costos y planes que definan horas, incidencias, cambios, tiempos de respuesta y excedentes para ofrecer mantenimiento. |
| Compatibilidad y auditoría | Acordar el tratamiento del [rol técnico](IMPLEMENTACION/10-MODULO-COLABORADORES.md) y los [catálogos globales](IMPLEMENTACION/20-MODULO-CONFIGURACION.md) antes de modificar contratos o datos. Definir el alcance del registro de IP y navegador y la verificación del sello de integridad en [16-P-06 y 16-P-05](IMPLEMENTACION/16-MODULO-AUDITORIA.md). |

## 3. Completar las primeras fases

1. Definir en [25-P3](IMPLEMENTACION/25-MODULO-RIESGOS.md) el criterio para reducir el riesgo residual por control. Preservar el umbral ya implementado y comprobar el aislamiento entre clientes.
2. Preparar [28-P1](IMPLEMENTACION/28-MODULO-NETDOCTOR.md) con ejemplos ficticios de búsqueda por síntoma. Para [29-P6](IMPLEMENTACION/29-MODULO-CATALOGO-EQUIPOS.md) verificar el enlace por modelo y firmware, incluida la ausencia de coincidencia. En [30-P1](IMPLEMENTACION/30-MODULO-INTEGRACIONES-OPENSOURCE.md) aprovechar la envoltura común existente y completar consulta, vista por evento, filtros y retención.
3. Mantener [28-P3](IMPLEMENTACION/28-MODULO-NETDOCTOR.md) y `30-P6` bloqueados por sus puertas de seguridad. El tablero no autoriza acciones sobre infraestructura de clientes.

## Controles antes de promover una versión

Seguir el [orden de entrega](PLANIFICACION/33-PLATAFORMA-ENTREGA-Y-AUTOMATIZACION.md). Primero acreditar un PR de npm de Dependabot (`33-P-05`) y ensayar la reversión de la misma versión en staging (`33-P-06`). Conservar la evidencia de restauración de `33-P-08`. Verificar las protecciones de producción (`33-P-07`) y las alertas ante fallos (`33-P-09`) antes de promover. Los pilotos de agentes (`33-P-10` y `33-P-11`) vienen después.

Comprobar el CI del cambio exacto, el acceso y los datos por organización, las copias y la recuperación en el entorno de destino. La fusión y la publicación requieren autorización humana. [Verificación y evidencia](IMPLEMENTACION/33-PLATAFORMA-ENTREGA-Y-AUTOMATIZACION.md).

## Historial del 14 de diciembre

[Orden de trabajo anterior](https://github.com/marksato13/py-00/blob/982cc83d0627b60730547bf786a9870b2b055783/DOCUMENTOS/ROADMAP.md) · [Entrega de referencia](https://github.com/marksato13/py-00/pull/416). Estos casos se conservan para regresión.

- ~~Revisar topes y avisos antes de integrar~~. [36-P-08](IMPLEMENTACION/36-MODULO-ORDENES-DE-TRABAJO.md) se integró en [#424](https://github.com/marksato13/py-00/pull/424), después de [Inicio por perfil](IMPLEMENTACION/02-MODULO-DASHBOARD.md) y [Comercial](IMPLEMENTACION/COMERCIAL.md).
- ~~Completar el alta y edición de productos, los filtros y la caducidad de permisos~~. Constan cerrados [20-P-03](IMPLEMENTACION/20-MODULO-CONFIGURACION.md), [34-P-02 y 34-P-05](IMPLEMENTACION/34-MODOS-NINJA-SEC-Y-NINJA-DEV.md) y [37-P-09](IMPLEMENTACION/37-ACCESOS-GRANULARES.md).
- ~~Completar aprobación en lote, trazabilidad de reportes y avisos de vencimiento~~. Ver [17-P-03](IMPLEMENTACION/17-MODULO-APROBACIONES.md), [09-P-05](IMPLEMENTACION/09-MODULO-REPORTES.md) y [Alertas](IMPLEMENTACION/18-MODULO-ALERTAS.md).

### Del proyecto a la entrega

| Trabajo | Prueba para aceptarlo |
| --- | --- |
| [Proyectos privados y avance](https://github.com/marksato13/py-00/pull/410) | Convertir una idea una sola vez, validar el resumen para otro administrador, aislar entregas y comprobar el 24 % de Desarrollo con datos sintéticos. |
| [12-P-17 · Estado de GitHub](https://github.com/marksato13/py-00/pull/411) | Etiquetar un issue abierto, comprobar «En curso» y cerrarlo. Solo el cierre suma al hito. |
| [20-P-05 · Umbrales de alertas](https://github.com/marksato13/py-00/pull/412) | Mostrar los valores de la organización, validar el intervalo, guardar, recargar y permitir reintentar si falla la lectura. |
| [12-P-22 · Alianzas e Inbox](IMPLEMENTACION/12-MODULO-PROYECTOS.md) | Entrar desde la ficha, comprobar el destinatario y el modo de lectura. Verificar que solo el equipo autorizado tenga acceso al detalle. |

### Equipo y entregas

| Trabajo | Prueba para aceptarlo |
| --- | --- |
| [12-P-18 · GitHub del equipo](IMPLEMENTACION/12-MODULO-PROYECTOS.md) | Filtrar por responsable, repositorio, estado e hito. Si falta permiso de tareas, el Centro no consulta GitHub. |
| [22-P-06 · Tareas y evidencia](IMPLEMENTACION/22-MODULO-TAREAS-PORTAL.md) | Ir de una tarea a su ticket o hallazgo sin cruzar proyectos ni organizaciones. |
| [19-P-02 y 19-P-06 · Documentos](IMPLEMENTACION/19-MODULO-DOCUMENTOS.md) | Conservar versiones y distinguir documentos vigentes de los vencidos en el portal. |

[Pruebas conjuntas y preparación del despliegue](IMPLEMENTACION/33-PLATAFORMA-ENTREGA-Y-AUTOMATIZACION.md#pruebas-de-equipo-documentos-y-trazabilidad)

Las propuestas históricas por tandas, fechas académicas y estimaciones de agosto se retiraron de la planificación activa. [Consultar el corte anterior](https://github.com/marksato13/py-00/blob/5ec0a0f998774c65513c969b4104c3bcd751c1af/DOCUMENTOS/ROADMAP.md).
