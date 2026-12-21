# Dónde vive cada función y cómo cambiarla

[Mapa técnico](MAPA-SISTEMA.md) · [Entornos](ENTORNOS-Y-LIMITES.md) · [Requisitos](../PLANIFICACION/README.md) · [Avance generado](../IMPLEMENTACION/00-BACKLOG-GLOBAL.md) · [Orden de trabajo](../ROADMAP.md)

Corte del código de la [versión 510](https://github.com/marksato13/py-00/pull/510). La agrupación sirve para ubicar cambios y pruebas. Son familias funcionales, independientes del orden de carpetas y de lo que se habilite en un entorno.

## 1 · Cómo leer el inventario

El [árbol de páginas](../../PY-MK/frontend/src/app/) contiene 78 archivos `page.tsx`, con 11 en el grupo público, 13 en el portal, 53 en el panel y la redirección de alianzas. Las [49 carpetas de módulos](../../PY-MK/backend/app/modules/) incluyen capacidades compartidas y adaptadores sin pantalla propia. Los 37 módulos del tablero cuentan compromisos de entrega. Cada cifra responde a una pregunta diferente.

| Entrada | Qué se puede hacer | Cómo se decide el acceso |
|---|---|---|
| Web y acceso | Consultar la oferta, contactar, ingresar o recuperar contraseña. | Las páginas públicas no conceden acceso a datos privados. Ver [01-P-06](ACCESO-GOOGLE.md). |
| `/portal` | Revisar el trabajo de la empresa vinculada. | `client` y su alcance de empresa. Probar también el caso sin empresa. |
| `/portal/projects` | Colaborar en lo asignado. `/alianzas` redirige aquí. | `partner` usa asignaciones. Comprobar también el caso sin proyectos. |
| `/dashboard` | Atender, ejecutar, coordinar y controlar. | `super_admin`, `admin` y `collaborator` según organización, capacidad, línea y recurso. |

El [menú](../../PY-MK/backend/app/core/navegacion.py) agrupa la operación común y los modos Ninja Dev y Ninja Sec. Contrastar el menú de `/api/v1/navigation/me` con los [controles efectivos del servidor](../GUIAS/matriz-de-acceso-por-rol.md). Las [cápsulas](../../PY-MK/backend/app/core/features.py) también influyen. En la configuración predeterminada, `telemetria` deja fuera integraciones, hardening y reporte SOC. Con `colabora` apagada, la ruta pública queda fuera y la gestión interna de postulaciones sigue su propio control.

## 2 · Familias y módulos del backend

Las rutas de esta tabla se leen después de `/dashboard/` salvo que comiencen con barra. Cada carpeta de `app/modules` se lista una vez por su función principal. Para encontrar las operaciones reales, partir del [registro de rutas](../../PY-MK/backend/app/api/router.py).

| Familia | Pantallas de referencia | Módulos |
|---|---|---|
| Identidad y administración | `users`, `perfil`, `settings` y sus páginas de accesos, líneas y menús | `auth`, `users`, `organizations`, `navigation`, `business_lines`, `catalogs` |
| Catálogo y captación | `/contacto`, `leads`, `services`, `soluciones`, `clients` | `leads`, `services`, `solutions`, `clients` |
| Preparación del trabajo | `ideas`, `projects`, `settings/procedimientos` | `ideas`, `projects`, `requirements`, `workflow_templates` |
| Coordinación y evidencia | Centro del proyecto, `/portal/projects` y `/portal/documents` | `tracking`, `alliances`, `acceptance`, `docs`, `payments` |
| Pedidos, agenda y soporte | `work-requests`, `quotes/[id]`, `work-orders`, `work-windows`, `support-tickets` | `work_orders`, `work_windows`, `support_tickets` |
| Desarrollo y operación del cliente | `ninja-dev`, `panel-dev`, `sistemas` y `despliegues` | `client_systems`, `deployments` |
| Personas y aprendizaje | `applications`, `collaborators`, `formacion` y `oficina` | `recruitment`, `collaborators`, `certifications`, `skills`, `growth`, `study`, `office` |
| Seguimiento y control | `/dashboard`, `reports` y `audit` | `dashboard`, `reports`, `alerts`, `audit` |
| Equipos e integraciones | `devices`, `catalog-devices`, `integrations`, `netdoctor` | `devices`, `device_catalog`, `integrations`, `collection`, `netdoctor` |
| Revisión y riesgo | `security-reviews`, `hardening`, `vulnerabilities` y `risks` | `security_reviews`, `hardening`, `vulnerability_inventory`, `health_score`, `risk_scoring`, `risks` |
| Gobierno | `compliance`, `sgsi`, `audits` y `architecture` | `compliance`, `audits`, `architecture` |

**Dos distinciones para el menú.** `/dashboard/audit` muestra el registro de acciones para superadministración. `/dashboard/audits` gestiona encargos de auditoría. `/dashboard/ninja-dev` contiene la guía y `/dashboard/panel-dev` la operación. Conviene diferenciar la intención en los textos de navegación, conservando las [redirecciones vigentes](../../PY-MK/frontend/next.config.ts).

## 3 · Puntos de decisión

| Si alguien necesita… | Recorrido existente | Criterio a conservar |
|---|---|---|
| Consultar un servicio | `/portal/services` genera una solicitud de servicio. Administración puede convertirla a proyecto. | Explicar si el siguiente paso es contacto o evaluación. Evitar prometer una oferta formal inmediata. |
| Obtener una oferta con importe y vigencia | `/portal/work-orders` → solicitud de trabajo → `/dashboard/work-requests` → cotización → aprobación → orden. | Verificar un solo efecto de aprobación y el cliente de la orden. El enlace a un proyecto es explícito. |
| Convertir una idea | `/dashboard/ideas` → proyecto → planificación y entregas. | La conversión se prueba por separado de la aprobación de una orden. |
| Incorporar un aliado | `/dashboard/projects/{id}/centro?seccion=alianzas` y `?seccion=inbox`. | La asignación limita los proyectos. Probar que el buzón interno conserva sus controles. |
| Editar la portada | Destacados dentro de `/dashboard/services`. | La administración de contenido es parcial. `/cms`, la aprobación editorial general y sus versiones son propuestas. |
| Solicitar soporte | `/portal/tickets` → `/dashboard/support-tickets`. | Conservar historial de cambios y delimitar visibilidad por cliente. |

Fuentes del recorrido · [Servicios](../../PY-MK/backend/app/modules/services/routers/router.py) · [Pedidos y órdenes](../../PY-MK/backend/app/modules/work_orders/routers/router.py) · [Ideas](../../PY-MK/backend/app/modules/ideas/router.py) · [Centro de proyecto](../../PY-MK/frontend/src/app/%28admin%29/dashboard/projects/%5BprojectId%5D/centro/page.tsx) · [Destacados](../../PY-MK/backend/app/modules/services/routers/homepage.py).

## 4 · Si mañana cambiamos la tecnología

1. **Definir el efecto que debe sobrevivir.** Por ejemplo, una nueva pantalla o un proveedor de correo distinto deben conservar el mismo destino por rol y la recuperación de un solo uso. Identificar quien lo acepta.
2. **Inventariar consumidores.** Buscar enlaces históricos, rutas, contratos, informes, auditoría, adjuntos y tareas en segundo plano. Anotar las diferencias por ambiente.
3. **Probar una función entera en QA.** Incluir dos organizaciones de ejemplo, un usuario permitido y uno ajeno, la llamada directa, el reintento y un fallo parcial. Cambiar la capa mínima y comprobar el consumidor anterior.
4. **Preparar la salida.** Si hay datos, ensayar migración y recuperación de una muestra con archivos. Validar la ruta anterior y evitar dos sistemas escribiendo el mismo estado. Antes de retirar componentes definir la evidencia de desuso.
5. **Entregar con trazabilidad.** Requisito → ficha → PR → revisión → prueba → ambiente y reversión. Para [33-P-06](../IMPLEMENTACION/33-PLATAFORMA-ENTREGA-Y-AUTOMATIZACION.md) queda demostrar la reversión de la versión candidata. La actualización de esta guía no cierra la prueba.

La [guía pública por escenario](https://github.com/marksato13/ninjatech-arquitectura/tree/main/02-ARQUITECTURAS) orienta una elección. El contrato y los resultados de esta aplicación se verifican aquí. Si cambia una tabla, ruta o cápsula, revisar el [mapa generado](MAPA-SISTEMA.md), la matriz de acceso y la ficha correspondiente.
