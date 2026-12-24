# 34 - Modos Ninja Sec y Ninja Dev

> Plan del 2026-11-25 · [Checklist y evidencia](../IMPLEMENTACION/34-MODOS-NINJA-SEC-Y-NINJA-DEV.md) revisados el 2026-12-14.
> El selector y la guía están integrados. Los pasos 02 a 04 conservan diferencias de alcance.
> [Extensión planificada por línea exacta](LINEAS-CLOUD-INFRA.md) para Cloud, Infra y el resto del catálogo.
> Depende de: `#36` (menú ordenado por flujo) y del sistema visual con temas
> `ninja-sec` y `ninja-dev`.

## Objetivo

El selector de la cabecera permite concentrarse en el trabajo de **Ninja Sec** o **Ninja Dev**, o ver **Todo**. Solo cambia la vista. Los permisos por persona y línea se especifican en el [módulo 37](37-ACCESOS-GRANULARES.md).

## Diseño previsto

Las tablas describen el objetivo original. El checklist distingue el comportamiento entregado y lo que queda pendiente.

| Tema | Decisión | Por qué |
|---|---|---|
| Qué es el modo | Una **preferencia de vista**, no un permiso | Los permisos siguen en `require_roles` y `organization_id`. Un modo nunca abre ni cierra un endpoint |
| Dónde se guarda | En el navegador (`localStorage`, con `try/catch`), con `Todo` por defecto | Es una comodidad por persona; no hace falta tabla |
| Quién lo ve | Super admin y admin. El colaborador entra en el modo de su área si solo tiene una, y en `Todo` si tiene ambas | Un colaborador de Dev no necesita las herramientas de Sec |
| Cómo se sabe el área de un proyecto | Columna nueva `areas.business_line` (`sec`, `dev` o vacía) | El texto del slug era ambiguo para un área como «Redes». Desde #239 prevalece la familia de la línea del proyecto |
| Cómo se sabe el área de una opción del menú | Campo `linea` en cada `Opcion` de `app/core/navegacion.py`: `sec`, `dev` o `comun` | El menú ya viene del servidor; se filtra donde ya se decide qué se muestra |
| Aspecto | El modo activa el tema `ninja-sec` (esmeralda) o `ninja-dev` (violeta) | Se nota al instante en qué modo estás |

## Qué cambia en cada pantalla

| Pantalla | Todo | Ninja Sec | Ninja Dev |
|---|---|---|---|
| **Menú** | Todo | Comercial, Operación, **Herramientas Ninja Sec**, Equipo, Control | Comercial, Operación, **Herramientas Ninja Dev**, Equipo, Control |
| **Dashboard** | Las dos áreas lado a lado | Proyectos de seguridad, revisiones, riesgos altos, vulnerabilidades abiertas, ventanas pendientes | Proyectos de desarrollo por fase, entregas de la semana, despliegues, tickets de soporte de sistemas |
| **Proyectos** | Todos, con etiqueta de área | Solo proyectos del área Sec | Solo proyectos del área Dev, con vista de sprints o fases |
| **Servicios** | Todo el catálogo | Servicios del área Sec | Servicios del área Dev |
| **Clientes** | Todos | Clientes con algún proyecto o servicio Sec | Clientes con algún proyecto o servicio Dev |
| **Tickets** | Todos | Del área Sec | Del área Dev |
| **Formación** | Todo | Certificaciones de seguridad y redes | Certificaciones de desarrollo y nube |

Lo común (Leads, Clientes, Tickets, Equipo, Control) aparece en los dos
modos, filtrado cuando tiene sentido.

## Herramientas Ninja Dev (nuevas en el menú)

Se apoyan en la guía `DOCUMENTOS/NINJA-DEV/` (redactada con Codex, revisada a
mano). La regla del usuario: **no llenar la plataforma de módulos**. Primero
se muestra la guía; solo se convierte en módulo lo que ahorra trabajo real.

| Opción | Qué es | ¿Módulo o guía? | Esfuerzo |
|---|---|---|---|
| **Guía Ninja Dev** | Flujo de trabajo, reuniones con el cliente, documentos, stack recomendado, despliegues, uso de IA con referencias | Guía (como la Guía SGSI) | S |
| **Estimador de costos** | Horas por tarea × tarifa + infraestructura + licencias + soporte; exporta a la plantilla de cotización | **Módulo**: calcula y se guarda en el proyecto | M |
| **Planes de servicio** | Básico, Profesional, A medida y mantenimiento mensual, sin precios en la plataforma | Guía; los precios siguen en `ninjatech-empresa` | S |
| **Registro de despliegues** | Qué versión se desplegó, dónde, quién y cómo se vuelve atrás | **Módulo**, colgado del proyecto | M |
| **Documentos desde plantilla** | Propuesta, alcance, acta de kickoff y de conformidad, rellenados con los datos del proyecto | **Módulo**: reutiliza `PLANTILLAS` de `ninjatech-empresa` | L |
| **Catálogo de stack** | Stack recomendado por tipo de proyecto | Guía | S |

## Orden original de trabajo

1. **Datos** (T4, agente principal): migración `areas.business_line`, con
   relleno inicial desde el slug y el nombre y prueba de subida y bajada en
   PostgreSQL desechable. Respaldo de producción antes de desplegar.
2. **Menú** (T4). `linea` en cada `Opcion`. `/navigation/me` devuelve `lines`
   con las rutas visibles de la persona y su valor `sec`, `dev` o `comun`.
   Los accesos directos y la barra lateral usan el mismo filtro. Si se declara
   `lines`, toda ruta ausente o inválida se oculta. Solo las versiones anteriores
   que omitan el campo permiten usar la clasificación del grupo.
3. **Selector de modo y tema** (T3): cabecera, `localStorage` y tema.
4. **Dashboard por modo** (T3): reutiliza los widgets del dashboard honesto
   (`#34`); solo datos reales.
5. **Filtros por modo** en Proyectos, Servicios, Clientes y Tickets (T3), con
   el área que ya devuelven los endpoints.
6. **Guía Ninja Dev** en `/dashboard/ninja-dev` (T3), leyendo los Markdown.
7. El estimador, el registro de despliegues y los documentos desde plantilla se siguen en [35-P-04, 35-P-02 y 35-P-06](35-NINJA-DEV-OPERACION-Y-CLIENTES.md).

## Criterios de aceptación

- Cambiar de modo no cambia ninguna respuesta del backend que no sea un
  filtro pedido por el propio frontend; un usuario en modo Dev que abre una
  URL de Sec la ve igual si su rol lo permite.
- Sin `business_line`, un área cuenta como de las dos líneas: nada desaparece
  por falta de datos.
- Las pruebas de menús por rol siguen pasando y fijan la `linea` de cada
  opción.
- El modo elegido sobrevive a recargar la página y no rompe con el
  almacenamiento bloqueado.

## Fuera de alcance

- La gestión de permisos se sigue en el módulo 37.
- El plan original remitía tareas y sprints a ClickUp. El alcance actual de proyectos y tareas figura en los módulos [12](12-MODULO-PROYECTOS.md) y [22](22-MODULO-TAREAS-PORTAL.md).
