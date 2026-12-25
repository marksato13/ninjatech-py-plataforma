---
name: nt-tarea
description: Cómo empezar, decidir y entregar una tarea D-NN del plan de Duet en NinjaTech Plataforma. Usar siempre, antes de tocar código y otra vez antes de abrir el PR.
---

# Hacer una tarea de principio a fin

## Antes de editar

1. Lee la ficha completa en `DOCUMENTOS/DUET/PLAN-MAESTRO.md`: problema, aceptación, skills y criterio.
2. Comprueba que nadie la tenga y que lo que figura en «Espera a» ya esté fusionado:
   `gh pr list --state all --search "D-NN in:title"`. Sin `gh`, usa la herramienta de GitHub de la sesión.
3. Carga las skills que nombra la ficha. Si una no carga, lee su archivo en `.claude/skills/<nombre>/SKILL.md`.
4. Lee el código real y sus pruebas. La ficha puede estar desactualizada: manda el código.
5. Reproduce el problema con una prueba que falle. Si ya no ocurre, dilo y no inventes trabajo.

## Criterio para decidir

Cuando haya varias opciones, este es el orden:

1. No se filtra ni se pierde ningún dato.
2. La persona entiende qué pasó y puede seguir.
3. Se reutiliza lo que ya existe en el repositorio.
4. El cambio es el más pequeño que cumple toda la aceptación.
5. Se ve bien y es coherente con el resto.

- Duda pequeña y reversible: decide, y explícalo en el PR.
- Duda sobre dinero, datos reales, producción o borrar información: detente y pregunta.
- Si aparece otro fallo en la misma pantalla y es corto, corrígelo. Si es largo, anótalo en el PR.
- Una dependencia nueva solo se añade si escribirlo a mano sería peor. Justifícala.

## Antes de abrir el PR

- Vuelve a leer tu diff completo como si fuera de otra persona. Quita lo que no pide la tarea.
- Repasa la aceptación punto por punto y di con qué prueba se cumple cada uno.
- `next dev` modifica `PY-MK/frontend/next-env.d.ts`: no lo incluyas.

El PR va a `develop`, con el código de la tarea en el título, y contiene:

```
## Qué mejora
## Cómo se cumple cada punto de la aceptación
## Skills usadas y qué decidiste con cada una
## Comprobaciones: pasó / falló / no se ejecutó, con motivo
## Qué queda pendiente o necesita decisión
```

Sigue el PR hasta que el CI termine. Si falla, corrige en la misma rama. No lo fusiones.
