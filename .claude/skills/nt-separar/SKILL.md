---
name: nt-separar
description: Dividir una pantalla grande en piezas sin cambiar lo que hace. Usar cuando la tarea pida separar, reducir líneas o quitar estilos en línea.
---

# Separar sin romper

1. **Fija el comportamiento.** Ejecuta sus pruebas. Si no hay, escríbelas primero contra el código actual.
2. **Busca las costuras.** Se separa por lo que la persona hace: filtrar, mirar la lista, crear, editar. No por número de líneas.
3. **Mueve una pieza cada vez** y vuelve a pasar las pruebas.
4. **Mejora después,** en otro commit, para que se pueda revisar.

## Cómo repartir

- La página conserva la dirección, los permisos y las consultas compartidas.
- Cada pieza lleva su propio guardado y sus errores.
- Las funciones puras y las constantes van en `datos.ts`.
- Una pieza con más de ocho propiedades suele estar mal cortada.
- No crees piezas genéricas para un solo uso.

## Lo que se suele perder

- Filtros que vivían en la dirección y el botón «atrás».
- El borrador, si la pieza se desmonta al cerrar. Mantenla montada o guarda el borrador fuera.
- Consultas que antes se desactivaban sin permiso: `enabled` debe seguir igual.
- El foco al abrir y cerrar diálogos.

## Estilos en línea

Usa las clases existentes o un módulo CSS. Se queda en línea solo lo que se calcula al dibujar, como el ancho de una barra.

Es buena señal que la página se lea de arriba abajo como un índice.
