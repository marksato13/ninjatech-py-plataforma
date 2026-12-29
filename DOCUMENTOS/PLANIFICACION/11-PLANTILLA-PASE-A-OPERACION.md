# Expediente editable de entrega

Completar en el proyecto que recibe el servicio. Mantener una copia por versión de entrega.

| Campo | Valor |
| --- | --- |
| Servicio, tipo de oferta y versión | [Completar] |
| Solicitud, cotización y proyecto | [IDs o enlaces internos] |
| Organización y dueño del servicio | [Completar] |
| Destino y perfil | [Web simple / TI gestionado / Cloud / TI-OT] |
| Artefacto, versión y evidencia de integridad | [Completar] |
| Alcance, exclusiones y dependencias | [Completar] |
| Ventana y zona horaria | [Completar] |
| Aceptación operativa y de cliente | [Completar] |

## Documentos y decisiones

| Documento | Aplica o excepción aprobada | Versión y evidencia | Responsable | Revisor y fecha |
| --- | --- | --- | --- | --- |
| Arquitectura de solución (SAD) | | | | |
| Manual de despliegue | | | | |
| Matriz de comunicaciones | | | | |
| Pruebas y evidencias | | | | |
| Plan de reversión | | | | |
| Runbook | | | | |
| Solicitud de cambio (RFC) | | | | |
| SLA y escalamiento | | | | |
| Acta de entrega | | | | |

### Arquitectura y despliegue

Registrar componentes, entornos, diagramas, flujos de datos, dependencias, artefactos y versiones. Enlazar las instrucciones de instalación, responsable y comprobación de cada paso. Identificar variables y referencias al gestor de secretos.

### Matriz de comunicaciones

| Origen y zona | Destino y zona | Puerto o servicio | Protocolo y sentido | Justificación | Dueño / vigencia / aprobación |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

### Pruebas y reversión

| Caso | Entorno | Resultado esperado | Resultado y evidencia | Criterio de salida |
| --- | --- | --- | --- | --- |
| | | | | |

| Disparador de reversión | Acción y orden | Ejecutor | Evidencia posterior |
| --- | --- | --- | --- |
| | | | |

### RFC, operación y SLA

| Impacto | Ventana | Gestor de cambio / CAB | Áreas notificadas | Decisión |
| --- | --- | --- | --- | --- |
| | | | | |

| Métrica o alerta | Umbral | Cobertura | Respuesta y escalamiento | Enlace al procedimiento |
| --- | --- | --- | --- | --- |
| | | | | |

| Prioridad | Primera respuesta | Restauración objetivo | Horario | Exclusiones acordadas |
| --- | --- | --- | --- | --- |
| | | | | |

## Cierre y traspaso

- [ ] Dev identificó y documentó el artefacto.
- [ ] QA validó en un entorno aislado y dejó evidencia.
- [ ] Infra y Seguridad revisaron dependencias, comunicaciones y reversión.
- [ ] El responsable autorizó el RFC y la ventana según criticidad.
- [ ] Si aplica TI/OT, el responsable de planta aprobó y se registró el resultado FAT/SAT aplicable.
- [ ] Infra registró el despliegue y los resultados de la prueba de humo.
- [ ] Soporte recibió el runbook y verificó las alertas y escalamiento.
- [ ] El dueño del servicio aceptó la operación y registró pendientes.

### Conformidad

| Responsabilidad | Persona | Fecha | Decisión y observaciones |
| --- | --- | --- | --- |
| Ejecución técnica | | | |
| Validación | | | |
| Operaciones | | | |
| Dueño del servicio | | | |
