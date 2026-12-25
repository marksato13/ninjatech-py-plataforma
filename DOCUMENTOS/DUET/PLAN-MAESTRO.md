# Plan maestro para Claude Duet

**Corte: 25 de diciembre de 2026.** Son 34 tareas para mejorar NinjaTech Plataforma, la herramienta con la que NinjaTech lleva clientes, cotizaciones, proyectos, trabajo y equipo.

Duet coordina. El código lo escriben sesiones de Claude Code sobre este repositorio, una por tarea. Cada sesión entrega un PR a `develop`. Claude, en la sesión principal de la plataforma, revisa y fusiona.

## Objetivos

| # | Objetivo | Se cumple cuando | Tareas |
|---|---|---|---|
| 1 | El cliente entiende y usa su portal | Un fallo de red siempre se distingue de «no hay datos» y se puede reintentar | D-02 a D-06 |
| 2 | El colaborador trabaja sin bloqueos | Sus tareas, órdenes y formación avisan del fallo y permiten seguir | D-07 a D-10 |
| 3 | Las fechas son correctas | Toda hora se muestra en `America/Lima`, aunque el equipo use otra zona | D-01, D-13, D-17, D-21, D-23 |
| 4 | Todos pueden usar los formularios | Cada campo tiene una etiqueta visible o un nombre accesible | D-11, D-13, D-14 |
| 5 | El código se mantiene con facilidad | Las pantallas grandes quedan en piezas, sin estilos en línea fijos | D-02, D-07, D-11, D-12, D-15 a D-20, D-22 |
| 6 | La plataforma hace más cosas | Mark, el equipo y el cliente resuelven sin salir de ella lo que hoy no pueden | D-25 a D-33 |

## Las cinco reglas

1. **Nada de producción, pagos ni fusiones.** Se entrega un PR a `develop`. La sesión principal lo revisa y lo fusiona.
2. **Nada de secretos ni datos reales.** No se abren `.env`, claves ni datos de clientes. Se prueba con datos inventados.
3. **El acceso no se cambia.** Se usan los controles existentes de sesión, rol y organización. Si una tarea exige cambiarlos, o crear una migración, se deja propuesto en el PR.
4. **Una tarea, un PR.** El título lleva su código, por ejemplo `fix(portal): ... (D-03)`. Antes de empezar se comprueba que nadie la tenga: `gh pr list --state all --search "D-03 in:title"`.
5. **Se dice la verdad sobre las pruebas:** pasó, falló o no se ejecutó, con el motivo.

## Lo demás lo decide la sesión

- Puede programar interfaz y servidor, crear componentes, rutas y pruebas, y rediseñar la pantalla de su tarea.
- Los archivos de cada ficha son el punto de partida. Puede tocar los que necesite, también los comunes, si explica por qué en el PR.
- Las cifras de líneas son una guía, no un límite.
- Puede corregir otros fallos que encuentre en la misma pantalla.
- Si la ficha está equivocada o hay una solución mejor, aplica la mejor y lo explica.
- Las dudas pequeñas las resuelve sin preguntar. Solo se detiene por las cinco reglas.

**Ocupado por otras sesiones, por ahora:** `dashboard/services`, `dashboard/settings`, Cobros y pagos, y el menú (`sidebar.tsx`, `topbar.tsx`).

### Consejos

- Lee `AGENTS.md` y `PY-MK/CLAUDE.md`. Crea la rama desde `origin/develop` con `feature/`, `fix/` o `refactor/`.
- Aprovecha `components/ui/`: `ErrorState`, `LoadingState`, `EmptyState`, `Button`, `Modal` y `DateLabel`.
- Mira el resultado a 390 px y en escritorio, en claro y oscuro, y recórrelo con teclado.
- Textos en español, cortos y claros.

### Comprobaciones

Desde `PY-MK/frontend`:

```bash
npm ci
npx tsc --noEmit
npx eslint . --max-warnings 0
npm test
NEXT_PUBLIC_API_URL=/api/v1 npm run build
```

Para el servidor, desde `PY-MK/backend`: `PYTHONPATH=. pytest -q` con las pruebas del módulo. El CI ejecuta la batería completa.

## Ritmo

1. **Prueba:** D-01. Con su PR en verde y el visto bueno de Mark, empieza todo lo demás.
2. **Después:** hasta cuatro sesiones a la vez. Conviene alternar una función nueva (D-25 a D-33) con una mejora (D-02 a D-23).
3. Con ocho PR abiertos se terminan esos antes de empezar otros, porque se fusionan de uno en uno.
4. Al acabar la lista, D-24 y D-34 generan la siguiente.

Un PR abierto indica que la tarea está en curso. Uno fusionado, que terminó. Este archivo no se edita para marcar avance.
## Tareas

Las rutas parten de `PY-MK/frontend/src/`, salvo que se indique otra. «Líneas» y «estilos» son los del corte.

### Prueba

#### D-01 · Fechas de Lima en requisitos, cambios, pruebas y documentos

- **Archivos:** `components/requisitos/requisitos.tsx`, `components/tickets/solicitud-cambio.tsx`, `components/uat/pruebas-aceptacion.tsx`, `components/portal/decision-documento.tsx`.
- **Problema:** usan `new Date(iso).toLocaleDateString(...)` sin zona. El servidor envía UTC sin zona, así que algo hecho en Lima por la noche puede mostrar el día siguiente.
- **Hacer:** reemplazar esos formatos por `fecha` de `components/portal/etiquetas.ts`. Revisar antes qué campo llega a cada uno: si es una fecha sin hora (`AAAA-MM-DD`), debe conservar su día.
- **Aceptación:** `2026-12-26T02:00:00` se muestra como 25 de diciembre, con el equipo en Lima, UTC y Madrid. Hay una prueba para ello. No cambia nada más.

### Cliente

#### D-02 · Documentos del portal

- **Archivos:** `app/(portal)/portal/documents/` (529 líneas, 21 estilos), `tests/portal-documentos.mjs` del frontend.
- **Hacer:** separar filtros, lista, ficha y formulario de subida. Añadir «Reintentar» a los fallos de proyectos y de tipos, que hoy solo avisan.
- **Aceptación:** la página queda por debajo de 200 líneas. Subir, descargar, aprobar y pedir cambios funcionan igual. Si falla la lista de tipos, los documentos siguen visibles y lo escrito en el formulario se conserva.

#### D-03 · Detalle de cotización y de orden

- **Archivos:** `app/(portal)/portal/quotes/[id]/page.tsx`, `app/(portal)/portal/work-orders/[id]/page.tsx`.
- **Problema:** un corte de red deja solo un texto, sin forma de reintentar.
- **Hacer:** usar `ErrorState`. Distinguir dirección no válida, no encontrado y fallo de conexión. Ofrecer volver al listado.
- **Aceptación:** pruebas de los tres casos. Si falla una actualización con datos ya cargados, la ficha se conserva con un aviso. Un 404 nunca revela si el documento es de otra empresa.

#### D-04 · Sistemas y tickets del portal

- **Archivos:** `app/(portal)/portal/sistemas/page.tsx`, `app/(portal)/portal/tickets/page.tsx`.
- **Problema:** si fallan las versiones de un sistema, o los sistemas al pedir un cambio, no se puede reintentar.
- **Hacer:** añadir el reintento y pasar los 14 estilos en línea a módulos CSS.
- **Aceptación:** reintentar no borra el ticket a medio escribir. Los dos fallos tienen prueba.

#### D-05 · Inventario del portal

- **Archivos:** `app/(portal)/portal/inventory/page.tsx` (254 líneas, 14 estilos).
- **Problema:** si falla la carga de sedes, el filtro queda vacío sin avisar.
- **Hacer:** mostrar el fallo con reintento, separar filtros y tabla, y quitar los estilos en línea.
- **Aceptación:** el inventario sigue visible aunque fallen las sedes. «Sin equipos» y «ningún equipo coincide» se distinguen. La tabla se lee a 390 px.

#### D-06 · Servicios y lista de órdenes del portal

- **Archivos:** `app/(portal)/portal/services/page.tsx`, `app/(portal)/portal/work-orders/page.tsx`.
- **Hacer:** reintento en «No se pudieron cargar tus solicitudes» y paso de los 8 estilos a módulos CSS.
- **Aceptación:** el catálogo sigue visible si fallan las solicitudes. Hay prueba de carga, fallo, reintento y lista vacía.

### Colaborador

#### D-07 · Mis tareas

- **Archivos:** `app/(admin)/dashboard/mis-tareas/page.tsx` (450 líneas).
- **Hacer:** separar filtros, tarjeta de tarea y evidencia. Conservar las tareas de GitHub y el cambio de estado.
- **Aceptación:** la página queda por debajo de 200 líneas. Pasan `task-status.mjs`, `task-reference.mjs` y `create-task-dialog.mjs`. Un fallo al mover una tarea la deja en su estado real.

#### D-08 · Formación con reintento

- **Archivos:** `components/formacion/mi-nivel.tsx`, `mis-certificaciones.tsx`, `mis-skills.tsx`, `niveles-equipo.tsx`, `ruta-dialogos.tsx`, `tecnologia-panel.tsx` (todos en esa carpeta).
- **Problema:** varios avisos piden recargar la página o no ofrecen salida.
- **Hacer:** permitir reintentar solo la consulta que falló.
- **Aceptación:** lo escrito en un diálogo se conserva al reintentar. Hay prueba de fallo y recuperación.

#### D-09 · Detalle de órdenes y cotizaciones del equipo

- **Archivos:** `app/(admin)/dashboard/mis-ordenes/page.tsx`, `app/(admin)/dashboard/work-orders/[id]/page.tsx`, `app/(admin)/dashboard/quotes/[id]/page.tsx`.
- **Hacer:** lo mismo que D-03, en las pantallas internas.
- **Aceptación:** pruebas de dirección no válida, no encontrado y fallo de red. Las acciones por estado no cambian.

#### D-10 · Bloques de la ficha de proyecto

- **Archivos:** en `components/proyectos/`: `project-documents.tsx`, `project-recommendations.tsx`, `project-skills.tsx`, `proyectos-relacionados.tsx`, `relaciones.tsx`, `evidencias.tsx`, `plan-dialogos.tsx`.
- **Hacer:** reintento en cada bloque que falla, sin recargar la ficha.
- **Aceptación:** un bloque caído no oculta a los demás. Un 403 no ofrece reintentar. Pasa `project-skills.mjs`.

### Gestión

#### D-11 · Tickets del equipo

- **Archivos:** `app/(admin)/dashboard/support-tickets/` (504 líneas, 21 estilos).
- **Hacer:** separar bandeja, alta, detalle e importación. Revisar los campos cercanos a las líneas 370, 420, 421 y 500, que parecen no tener nombre accesible.
- **Aceptación:** la página queda por debajo de 200 líneas. Abrir un ticket por enlace, importar y exportar funcionan igual. Se conserva el borrador si falla el guardado.

#### D-12 · Listado de proyectos

- **Archivos:** `app/(admin)/dashboard/projects/page.tsx` (492 líneas, 11 estilos).
- **Hacer:** separar filtros, listado, alta y acciones en grupo. Añadir reintento al fallo de carga.
- **Aceptación:** la página queda por debajo de 200 líneas. Si una acción en grupo falla a medias, se indica cuáles fallaron y siguen en la lista. Los filtros se mantienen en la dirección.

#### D-13 · Sistemas y despliegues de Ninja Dev

- **Archivos:** en `components/ninja-dev/`: `despliegues-board.tsx`, `ficha-sistema.tsx`, `form-sistema.tsx`, `sistemas-lista.tsx`, `etiquetas.ts`.
- **Problema:** hay unos 16 campos sin nombre accesible aparente. `fechaCorta` usa la zona del equipo y no la de Lima.
- **Hacer:** etiquetar los campos y fijar `America/Lima` en las fechas con hora. Las fechas sin hora conservan su día.
- **Aceptación:** prueba de ambas clases de fecha en tres zonas. Cada campo se encuentra por su nombre en la prueba.

#### D-14 · Campos sin nombre en Revisiones, Soluciones y postulación

- **Archivos:** `components/security-reviews/review-attachments.tsx`, `review-findings.tsx`, `review-recommendations.tsx`; `components/soluciones/dialogos.tsx`; `components/public/job-application-form.tsx`.
- **Hacer:** confirmar los campos señalados y darles etiqueta visible. Mostrar los errores junto al campo.
- **Aceptación:** cada formulario se completa solo con teclado y cada campo se encuentra por su nombre. No cambian los datos enviados.

#### D-15 · Requisitos del proyecto

- **Espera a:** D-01. **Archivos:** `components/requisitos/` (el principal tiene 558 líneas y 23 estilos).
- **Hacer:** separar versión, configuración de aprobación, respuesta del cliente y edición. Añadir reintento.
- **Aceptación:** ningún archivo supera 250 líneas. Pasa `project-requirements.mjs`. Equipo y cliente ven las mismas acciones que antes.

#### D-16 · Pruebas de aceptación

- **Espera a:** D-01. **Archivos:** `components/uat/` (el principal tiene 504 líneas y 24 estilos).
- **Hacer:** escribir primero pruebas del comportamiento actual, porque no hay ninguna de interfaz. Después separar resumen, caso, edición y acta, y etiquetar los campos.
- **Aceptación:** las pruebas pasan antes y después. Cubren crear, editar, ordenar, aprobar, observar y un fallo al guardar que conserva el borrador.

#### D-17 · Ventanas de trabajo

- **Archivos:** `components/work-windows/` (456 líneas, 29 estilos).
- **Problema:** la hora elegida y la mostrada dependen de la zona del equipo.
- **Hacer:** interpretar y mostrar siempre hora de Lima, e indicarlo junto al campo. Separar tablero, formulario y autorización.
- **Aceptación:** elegir 22:00 envía 03:00 UTC del día siguiente en cualquier zona. Hay prueba de ida y vuelta, y de la anticipación de 72 horas.

#### D-18 · Solicitudes de cambio

- **Espera a:** D-01 y D-11. **Archivos:** `components/tickets/solicitud-cambio.tsx` (372 líneas, 19 estilos).
- **Hacer:** separar la vista del equipo y la del cliente, etiquetar campos y añadir pruebas.
- **Aceptación:** estimar, convertir, aprobar y rechazar conservan sus reglas. Un fallo no borra la estimación.

#### D-19 · Mapa de la guía SGSI

- **Archivos:** `components/sgsi/` (el mapa tiene 422 líneas y 38 estilos).
- **Hacer:** separar nodo, mapa, lista y detalle, y mover los estilos fijos.
- **Aceptación:** la lista ofrece la misma información que el mapa en móvil y con teclado. Se respeta la reducción de movimiento.

#### D-20 · Visor de configuración de equipos

- **Archivos:** `components/devices/config-visualizer.tsx` (354 líneas, 29 estilos).
- **Hacer:** separar carga del archivo, análisis y resultado. Añadir pruebas con configuraciones inventadas.
- **Aceptación:** archivo vacío, demasiado grande o ilegible explica su motivo. El contenido del archivo no se registra en la consola.

#### D-21 · Informes en PDF y Word en castellano y hora de Lima

- **Archivos:** `PY-MK/backend/app/modules/reports/services/pdf_service.py`, `consolidated_service.py` y sus pruebas.
- **Problema:** aparecen «Hostname» y «Vendor», y la fecha de generación sale en UTC.
- **Hacer:** usar «Nombre del equipo» y «Fabricante». Mostrar la hora de Lima e indicarlo. Revisar la fecha del nombre del archivo.
- **Aceptación:** pruebas sobre el documento generado, incluida una hora cercana a medianoche. No cambian permisos, consultas ni rutas.

#### D-22 · Ficha de integración

- **Archivos:** `app/(admin)/dashboard/integrations/[id]/page.tsx` (288 líneas, 23 estilos).
- **Hacer:** separar resumen, equipos, revisiones y responsable. Añadir reintento por bloque.
- **Aceptación:** se conserva el aviso de datos simulados. Un bloque caído no muestra ceros. No se conecta con ningún sistema real.

#### D-23 · Fechas en Auditoría y ficha de cliente

- **Archivos:** `app/(admin)/dashboard/audit/page.tsx`, `app/(admin)/dashboard/clients/[id]/soporte.tsx`, `lib/consolas.ts`.
- **Hacer:** hora de Lima para los instantes y el mismo día para las fechas sin hora.
- **Aceptación:** prueba en Lima, UTC y Madrid. Los filtros de Auditoría conservan sus resultados.

### Funciones nuevas

#### D-25 · Editor de arquitectura empresarial

- **Punto de partida:** `app/(admin)/dashboard/architecture/`, `lib/api/architecture.ts`.
- **Falta:** el servidor ya crea, edita y borra modelos, elementos y relaciones. La pantalla solo consulta y sincroniza.
- **Hacer:** crear, editar y borrar desde la pantalla, con un mapa y una lista equivalente.
- **Aceptación:** se crea un modelo con dos elementos y su relación, se edita y se borra sin salir de la pantalla. Borrar pide confirmación y explica qué se pierde.

#### D-26 · Quitar a un revisor de una postulación

- **Punto de partida:** `app/(admin)/dashboard/applications/[applicationId]/`, `PY-MK/backend/app/modules/recruitment/`.
- **Falta:** se asigna y se cambia el rol, pero no se puede quitar.
- **Hacer:** la ruta en el servidor con las mismas reglas de acceso que asignar, y la acción en la ficha.
- **Aceptación:** sus notas y evaluaciones se conservan, y la retirada queda en el historial y en la auditoría. Quien no administra no puede hacerlo. Hay pruebas de permiso y de otra organización.

#### D-27 · Sedes y contactos del cliente con formulario

- **Punto de partida:** `app/(admin)/dashboard/clients/[id]/`.
- **Falta:** «Nuevo contacto» y «Nueva sede» crean el registro al instante con un nombre provisional. El cargo y el contacto principal no se ven en la ficha.
- **Hacer:** un formulario que guarde solo al confirmar, y mostrar cargo, correo, teléfono y contacto principal.
- **Aceptación:** cancelar no crea nada. Queda claro quién es el contacto principal.

#### D-28 · Buscar y filtrar en el portal

- **Espera a:** D-04 y D-06. **Punto de partida:** tickets, proyectos y órdenes de `app/(portal)/portal/`.
- **Falta:** solo Documentos tiene buscador.
- **Hacer:** búsqueda y filtro por estado, guardados en la dirección para volver atrás o compartirla.
- **Aceptación:** funciona con teclado y en móvil. «Sin resultados» ofrece quitar los filtros.

#### D-29 · Conversación en los tickets del portal

- **Espera a:** D-04. **Punto de partida:** `app/(portal)/portal/tickets/`, `PY-MK/backend/app/modules/support_tickets/`.
- **Hacer:** comprobar qué puede leer y escribir hoy el cliente en `/{ticket_id}/events`. Con eso, mostrar los mensajes en orden y permitir responder.
- **Aceptación:** el cliente nunca ve notas internas, y hay una prueba de ello. Si falla el envío, lo escrito se conserva.

#### D-30 · Descargas para el cliente

- **Espera a:** D-05. **Punto de partida:** inventario del portal y `PY-MK/backend/app/modules/devices/`.
- **Hacer:** descargar en Excel el inventario propio, con los filtros elegidos y encabezados en castellano.
- **Aceptación:** el servidor decide la empresa a partir de la sesión, no de un dato enviado por la web. Hay prueba de que no salen equipos de otra empresa.

#### D-31 · Inicio del cliente útil

- **Punto de partida:** `components/dashboard/inicio/personal-portal.tsx`.
- **Hacer:** poner primero lo que espera su respuesta: cotizaciones, documentos, pruebas, órdenes y ventanas de trabajo. Cada aviso lleva directo a su acción. Usar solo datos que ya entrega la API.
- **Aceptación:** al responder, el aviso desaparece. Sin pendientes, se muestra el avance de sus proyectos. Un fallo parcial no se muestra como cero.

#### D-32 · Mi día para el colaborador

- **Espera a:** D-07. **Punto de partida:** `components/dashboard/inicio/personal-dashboard.tsx`.
- **Hacer:** reunir tareas, órdenes, tickets y revisiones asignadas, ordenadas por vencimiento, con acceso directo a cada una.
- **Aceptación:** vencido, para hoy y próximo se calculan con el día de Lima. No aparece trabajo de otras personas.

#### D-33 · Prueba completa del recorrido del negocio

- **Punto de partida:** las pruebas de Playwright que ya ejecuta el CI.
- **Hacer:** automatizar solicitud, cotización, aprobación del cliente, orden, ejecución y conformidad, con los roles de administrador, colaborador y cliente.
- **Aceptación:** crea sus propios datos, pasa tres veces seguidas y no usa esperas fijas.

#### D-34 · Mejora continua

- **Espera a:** D-24. **Hacer:** con los hallazgos de D-24, elegir los cinco de más valor y convertir cada uno en un PR propio: D-34a, D-34b y siguientes.
- **Aceptación:** cada PR explica qué problema resuelve y para quién. Los hallazgos grandes se proponen a Mark con una recomendación.
### Cierre

#### D-24 · Recorrido por rol y siguiente lista

- **Espera a:** las demás tareas de Cliente y Colaborador. **Archivos:** ninguno, es solo lectura.
- **Hacer:** levantar la aplicación en un entorno desechable con datos de demostración. Recorrer cliente, colaborador y administrador a 390 y 1440 px.
- **Entregar a Mark:** hallazgos con pantalla, pasos, resultado esperado, resultado real y gravedad. Un posible fallo de seguridad se comunica solo en privado, nunca en un issue o PR.
- **Aceptación:** cada hallazgo se puede repetir. Lo que no se probó figura como «no se ejecutó».
