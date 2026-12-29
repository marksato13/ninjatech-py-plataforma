# 11 · Catálogo de ofertas y ciclo de entrega

El catálogo comercial vive en **Servicios**. Cada ficha explica qué se vende, cuándo aplica, qué alcance se promete y cómo se comprueba la entrega. Las solicitudes, cotizaciones, proyectos y pases conservan su propio historial.

## Clasificación

| Tipo | Unidad de venta | Ejemplo |
| --- | --- | --- |
| Servicio | Actividad con alcance y criterio de aceptación | Rediseño web o diagnóstico SGSI |
| Solución | Resultado integrado con componentes y dependencias | Programación de Producción |
| Producto | Aplicación propia con modalidad y soporte definidos | NinjaTech Dojo o NinjaSec Solution |
| Paquete | Oferta con componentes, cantidades y vigencia | Paquete Fundador o Red y monitoreo inicial |

**Paquete** es el nombre que reemplaza «servicio padre». La línea de negocio controla acceso. El área técnica clasifica la oferta. La categoría inicial del bloque 01 usa `Tipo · Área` como texto compatible con el catálogo actual. El selector de área conserva el área oficial requerida para convertir una solicitud en proyecto.

## Flujo comercial y técnico

```mermaid
flowchart LR
  B[Biblioteca de ofertas] --> F[Ficha interna y revisión]
  F --> P[Publicación aprobada]
  P --> S[Solicitud y calificación]
  S --> Q[Cotización y alcance aceptado]
  Q --> J[Proyecto o trabajo]
  J --> D[Preparación del pase]
  D --> A[Aprobaciones]
  A --> V[Verificación de despliegue]
  V --> O[Operación, SLA y seguimiento]
```

1. **Preventa.** Calificar problema, resultado, volumen, dependencias, restricciones y evidencia. Clasificar oportunidad, riesgos, exclusiones, entregables, quién compra y quién acepta.
2. **Cotización.** Separar implementación, recurrencia, consumo, renovaciones, impuestos y partidas opcionales. Una versión aceptada conserva sus cantidades, alcances, condiciones y vigencia. Una revisión posterior del catálogo se usa en cotizaciones futuras.
3. **Inicio.** Convertir la solicitud por el flujo existente y enlazar la cotización aceptada. Seleccionar responsables, fecha, alcance y plantilla apropiada. Confirmar quién del cliente aprueba.
4. **Entrega.** Elegir perfil Web simple, TI gestionado, Cloud o TI/OT. Declarar documentos aplicables y justificar excepciones. Registrar el artefacto, sus fuentes y su versión.
5. **Operación.** Comprobar el servicio, confirmar monitoreo y escalamiento, entregar runbook y conservar conformidad. Si falla el criterio de salida, registrar la decisión de reversión y retomar desde validación.

## Plan de implementación

| Bloque | Resultado | Criterio de salida |
| --- | --- | --- |
| 01 · Biblioteca | Ofertas por área y tipo, fichas con preventa, cotización y comprobación, referencias verificadas, alta opcional como ficha interna | Un admin y un superadmin pueden preparar una ficha y guardarla con el flujo actual. Cliente, aliado y colaborador no reciben el editor |
| 02 · Catálogo estructurado | Tipos persistentes, composición de paquetes, cantidades, unidades, vigencias y referencias a repositorio, URL o documento | Versionar composición con la ficha. Los históricos conservan su composición. Impedir duplicados, vínculos ajenos y ciclos. Productos pueden cotizar soporte separado |
| 03 · Capacidades | Usar catálogo Skill y UserSkill. Relacionar una oferta con habilidad requerida, nivel, evidencia admitida y capacidad de entrega. Vincular o desvincular perfiles | El responsable comercial ve coincidencias dentro de su alcance. Colaborador o aliado ve sus vínculos autorizados. La habilidad por sí sola nunca otorga permisos |
| 04 · Comercial | Relacionar la ficha con solicitud y cotización. Congelar versión de catálogo al emitir y habilitar partidas de puesta en marcha, renovación y opcionales | Cotización reproducible; una edición de catálogo no altera montos, vigencia ni alcance ya emitidos |
| 05 · Entrega | Reutilizar plantillas de flujo por servicio, proyectos, documentos, cambios, ventanas, despliegues y trazabilidad | Generar expediente editable por perfil. Aprobaciones y evidencias quedan asociadas al proyecto y a la versión. Invalidar aprobación si cambia alcance crítico |
| 06 · Salida | Validar cinco perfiles, aislamiento, migración, estados de error y regresión del flujo público | CI verde, demo con datos ficticios y promoción mediante el flujo de release acordado |

## Paquete de entrega editable

Cada documento registra versión, estado, responsable, revisor, fecha, proyecto, servicio, versión del artefacto y enlace de evidencia. Los valores siguientes son campos iniciales. Cada perfil puede agregar requisitos y toda excepción necesita justificación y aprobación.

| Documento | Campos iniciales | Responsable / revisión |
| --- | --- | --- |
| SAD | Objetivo, componentes, diagrama, entorno, topología y dependencias, flujos de datos, limitaciones | Arquitectura / Infra y Seguridad |
| Manual de despliegue | Artefacto, versión, prerrequisitos, orden, variables sin valores secretos, comprobaciones y responsables | Dev / Infra |
| Matriz de accesos y comunicaciones | Zona y sistema origen/destino, puerto, protocolo, sentido, necesidad, dueño y vigencia | Infra / Seguridad |
| QA y evidencias | Caso, datos de prueba, entorno, esperado, resultado, enlace, responsable y aceptación | QA / Seguridad según riesgo |
| Reversión | Condición de activación, responsable, punto de recuperación, pasos, comprobación y comunicación | Dev e Infra / Operaciones |
| Runbook | Métricas, umbrales, observación, recuperación, horarios y escalamiento | Operaciones / Soporte |
| RFC | Alcance, impacto, fecha, ventana, riesgo, dependencias, coordinación y aprobaciones | Gestor de Cambios / CAB según criticidad |
| SLA | Horario, prioridades, respuesta, medición, exclusiones, escalamiento y revisión | Comercial y Soporte / cliente |
| Acta de entrega | Versión instalada, pruebas posteriores, pendientes aceptados y conformidad de operación | Infra y Operaciones / dueño del servicio |

### Perfiles de entrega

- **Web simple:** alcance, checklist de despliegue, smoke test, reversión y traspaso. Añadir SLA cuando se contrate soporte.
- **TI gestionado:** sumar SAD, runbook, ventana y aprobaciones según impacto.
- **Cloud:** añadir inventario de dependencias, matriz de comunicaciones, costo, monitoreo, recuperación y propietario de cuenta.
- **TI/OT:** requerir aprobador de planta, revisión de segmentación y zona de intercambio TI/OT, evidencia FAT/SAT según alcance, ventana autorizada y reversión validada. Las pruebas y el pase real pertenecen a la operación autorizada.

### Segregación de responsabilidades

Dev construye y documenta. Arquitectura e Infra diseñan dependencias y comunicaciones. QA verifica el candidato. Seguridad revisa el riesgo. El gestor de cambios o CAB autoriza cuando corresponda. Infra ejecuta el pase y Operaciones acepta y vigila. En TI/OT participa el responsable de planta. Un rol de acceso de la plataforma y una responsabilidad del proyecto se asignan por separado.

## Permisos y retención

- **Superadmin** gestiona el catálogo y aprueba publicación. La eliminación se reserva a registros sin uso. Los servicios en uso se desactivan.
- **Admin** edita y califica según el alcance de sus líneas, registra ofertas internas y solicita revisión.
- **Colaborador** aporta evidencia de habilidades y consulta trabajo asignado.
- **Aliado** accede a sus vínculos aprobados y al alcance explícito de sus proyectos.
- **Cliente** ve el catálogo publicado y sus solicitudes, cotizaciones, proyectos y aprobaciones habilitadas.
- Los enlaces GitHub se etiquetan como implementación, referencia técnica o producto. El bloque 01 enlaza únicamente repositorios públicos; el inventario de referencias privadas se mantiene local y su registro futuro se sirve por API autorizada. Un laboratorio o curso sirve como referencia y no acredita por sí solo una capacidad comercial.

## Recorrido del bloque 01

Abrir **Servicios → Biblioteca de ofertas**, filtrar por área y tipo, abrir una oferta y elegir **Preparar ficha interna**. Editar el título, elegir el área oficial y guardar. El registro usa el catálogo y la revisión existentes. Las notas de preventa quedan en la biblioteca y los componentes del paquete se copian como alcance editable. Los vínculos estructurados de composición, skills y expedientes tienen sus criterios en los bloques 02 a 05.


[Descargar plantilla editable de pase a operación](11-PLANTILLA-PASE-A-OPERACION.md).
