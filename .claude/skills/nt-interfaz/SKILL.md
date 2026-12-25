---
name: nt-interfaz
description: Diseño y comportamiento de pantallas en NinjaTech Plataforma. Usar al crear o cambiar una página, formulario, tabla, diálogo, aviso o texto visible en PY-MK/frontend.
---

# Interfaz

Es una herramienta de trabajo diario. Gana la pantalla que se entiende a la primera, no la más vistosa.
Mira antes dos pantallas ya ordenadas y sigue su forma: `components/servicios/` y `components/usuarios/directorio/`.

## Cuatro estados, siempre distintos

| Estado | Qué se muestra |
|---|---|
| Cargando | `Skeleton` o `LoadingState` |
| Sin datos | `EmptyState`, con la acción que toca |
| Sin resultados | `EmptyState` con «Quitar filtros» |
| Fallo | `ErrorState` con «Reintentar» |

- Un fallo nunca se muestra como cero ni como lista vacía.
- Si falla una **actualización** y ya había datos, se conservan con un aviso.
- Con 401, 403 o 404 se retira lo mostrado y no se ofrece reintentar.
- Reintentar repite solo la consulta que falló.

## Formularios

- Etiqueta visible en cada campo. El texto de ejemplo no la sustituye.
- El error va junto al campo y dice cómo corregirlo.
- Si el servidor da un motivo útil (400, 409, 422), se muestra ese motivo.
- Lo escrito se conserva si falla el guardado o si el diálogo se cierra sin querer.
- Mientras guarda: botón bloqueado y diálogo sin cerrar. No se envía dos veces.
- `maxLength` igual al límite del servidor.

## Piezas

- `components/ui/`: `Button`, `Modal`, `EmptyState`, `Skeleton`, `DateLabel`, `Pagination`. `ErrorState` y `LoadingState` están en `query-state`.
- Avisos y confirmaciones de `lib/alerts`. Nunca `alert()` ni `window.confirm`.
- Peticiones con `lib/api/` y claves de `lib/query-keys`. Tras guardar, invalida los listados afectados.
- Colores y medidas con las variables de `globals.css`. Sin colores escritos a mano ni `style={{}}` fijo.

## Diseño y texto

- Una acción principal por pantalla. Lo peligroso va aparte y pide confirmación.
- No encierres tarjetas dentro de tarjetas. No añadas adornos, degradados ni iconos sin función.
- Español claro y corto. Botones con verbo: «Guardar cambios», no «Aceptar».
- Sin guiones largos, sin inglés y sin nombres internos. Di qué pasó y qué hacer.

## Todos pueden usarla

- Todo se maneja con teclado y el foco se ve.
- Los botones de solo icono llevan `aria-label` con el nombre de la fila: «Editar Portal web».
- El estado no depende solo del color. Contraste mínimo de 4,5 a 1.
- Zonas táctiles de 44 px y respeto a `prefers-reduced-motion`.

## Comprobar

Mírala de verdad a 390 y 1440 px, en claro y oscuro: sin desborde horizontal ni errores de consola.
Recorre el caso feliz, un fallo de red y una lista vacía. Si no pudiste abrir un navegador, escribe «no se ejecutó».
