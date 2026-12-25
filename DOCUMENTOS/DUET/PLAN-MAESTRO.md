# Plan maestro para Claude Duet

**Corte: 25 de diciembre de 2026.** Son 24 tareas para mejorar NinjaTech Plataforma, la herramienta con la que NinjaTech lleva clientes, cotizaciones, proyectos, trabajo y equipo.

Duet coordina. El código lo escriben sesiones de Claude Code sobre este repositorio, una por tarea. Cada sesión entrega un PR a `develop`. Claude, en la sesión principal de la plataforma, revisa y fusiona.

## Objetivos

| # | Objetivo | Se cumple cuando | Tareas |
|---|---|---|---|
| 1 | El cliente entiende y usa su portal | Un fallo de red siempre se distingue de «no hay datos» y se puede reintentar | D-02 a D-06 |
| 2 | El colaborador trabaja sin bloqueos | Sus tareas, órdenes y formación avisan del fallo y permiten seguir | D-07 a D-10 |
| 3 | Las fechas son correctas | Toda hora se muestra en `America/Lima`, aunque el equipo use otra zona | D-01, D-13, D-17, D-21, D-23 |
| 4 | Todos pueden usar los formularios | Cada campo tiene una etiqueta visible o un nombre accesible | D-11, D-13, D-14 |
| 5 | El código se mantiene con facilidad | Las pantallas grandes quedan en piezas, sin estilos en línea fijos | D-02, D-07, D-11, D-12, D-15 a D-20, D-22 |

## Reglas de cada sesión

1. Lee `AGENTS.md`, `PY-MK/CLAUDE.md` y la ficha de tu tarea antes de editar.
2. Comprueba que nadie la tenga: `gh pr list --state all --search "D-NN in:title"`. Si ya hay un PR, elige otra.
3. Crea la rama desde `origin/develop`: `fix/d-NN-slug`, `refactor/d-NN-slug` o `feature/d-NN-slug`.
4. **Edita solo los archivos de tu ficha**, más las piezas nuevas junto a ellos y sus pruebas. Si necesitas otro archivo, detente y explícalo en el PR.
5. Confirma primero que el fallo existe. Si ya está corregido, no inventes un cambio: informa «ya no aplica».
6. Una corrección lleva una prueba que falla sin ella. Una separación en piezas conserva textos, permisos, direcciones y llamadas a la API.
7. Abre el PR en borrador al empezar, con el título `tipo(ámbito): descripción (D-NN)`. Márcalo listo al terminar. **No lo fusiones.**
8. Informa cada comprobación como **pasó**, **falló** o **no se ejecutó (motivo)**, con la salida real.

### Zonas que no se tocan

- Autenticación, sesiones, contraseñas, permisos, `organization_id`, migraciones, secretos, `.env*`, CI y `PY-MK/backend/app/core/`.
- `dashboard/services` y `dashboard/settings`: las lleva la sesión principal.
- Cobros y pagos, `sidebar.tsx`, `topbar.tsx`, `components/commercial/access.tsx`, `tracking/hitos-de-pago.tsx`, `lib/query-keys.ts`: las lleva otra sesión.
- `globals.css`, `package.json`, el lockfile y `components/ui/`: son comunes. Úsalos sin modificarlos.
- Producción, despliegues, servicios de pago y datos reales. Usa solo datos inventados.

### Diseño

- Reutiliza `components/ui/`: `ErrorState` y `LoadingState` (`query-state.tsx`), `EmptyState`, `Button`, `Modal` y `DateLabel`.
- Los estilos propios van en un `.module.css` junto a la pieza, con las variables de color existentes. Un estilo en línea solo se queda si su valor se calcula al dibujar.
- Prueba 390 px y escritorio, tema claro y oscuro, y uso con teclado. Nada se desborda ni pierde el foco.
- Textos en español, cortos y sin tecnicismos. No uses `alert()` ni `window.confirm`.

### Comprobaciones

Desde `PY-MK/frontend`:

```bash
npm ci
npx tsc --noEmit
npx eslint . --max-warnings 0
npm test
NEXT_PUBLIC_API_URL=/api/v1 npm run build
```

Si el cambio es de backend, desde `PY-MK/backend`: `PYTHONPATH=. pytest -q` con las pruebas del módulo. El CI ejecuta la batería completa.

## Ritmo

1. **Prueba:** solo D-01. No se abre otra tarea hasta que su PR tenga el CI en verde y Mark dé el visto bueno.
2. **Después:** hasta tres sesiones a la vez, en el orden de las tablas y respetando «Espera a».
3. **Tope:** seis PR abiertos. Al llegar, no se empieza otra tarea: se corrigen los que fallan.
4. Si una sesión falla dos veces por lo mismo, se detiene e informa la causa.

Un PR abierto indica que la tarea está en curso. Uno fusionado indica que terminó. Este archivo no se edita para marcar avance, porque provocaría conflictos.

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

### Cierre

#### D-24 · Recorrido por rol y siguiente lista

- **Espera a:** las demás tareas de Cliente y Colaborador. **Archivos:** ninguno, es solo lectura.
- **Hacer:** levantar la aplicación en un entorno desechable con datos de demostración. Recorrer cliente, colaborador y administrador a 390 y 1440 px.
- **Entregar a Mark:** hallazgos con pantalla, pasos, resultado esperado, resultado real y gravedad. Un posible fallo de seguridad se comunica solo en privado, nunca en un issue o PR.
- **Aceptación:** cada hallazgo se puede repetir. Lo que no se probó figura como «no se ejecutó».
