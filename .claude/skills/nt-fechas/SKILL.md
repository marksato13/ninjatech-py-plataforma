---
name: nt-fechas
description: Fechas y horas de Lima en NinjaTech Plataforma. Usar siempre que se muestre, filtre, compare, guarde o exporte una fecha u hora.
---

# Fechas

El servidor guarda **UTC sin zona**. Las personas ven **hora de Lima**, sin importar la zona de su equipo.

Lo primero es saber qué tipo de dato llega. Míralo en el modelo del servidor, no en el nombre del campo.

| Tipo | Ejemplo | Regla |
|---|---|---|
| Instante (`DateTime`) | `2026-12-26T02:00:00` | Se lee como UTC y se muestra en Lima: 25 de diciembre |
| Día (`Date`) | `2026-12-26` | Es ese día en todas partes. Nunca se convierte de zona |

## En la web

- Instante: `fecha` o `fechaHora` de `@/components/portal/etiquetas`.
- **Trampa:** `fecha()` y `DateLabel` convierten a Lima. Con un día sin hora muestran el anterior. Para un `Date` reordena el texto `AAAA-MM-DD`, sin pasar por `new Date`.
- «Hoy» es el de Lima: `diaDeLima()` de `components/ordenes/etiquetas`.
- Nunca `new Date(iso).toLocaleDateString()` sin `timeZone`.
- Un campo `datetime-local` usa la zona del equipo. Si se pide hora de Lima, conviértelo a mano y escribe «hora de Lima» junto al campo.

## En el servidor

- Se guarda con `utcnow()` de `app/core/time_utils.py`.
- Un filtro por día de Lima va de las 05:00 UTC a las 05:00 UTC del día siguiente, sin incluir el final.
- En PDF y Excel se escribe hora de Lima y se indica.

## Prueba mínima

Ejecuta la prueba en tres procesos, uno por zona, porque la zona se fija al arrancar:

```bash
for z in America/Lima UTC Europe/Madrid; do TZ=$z node --test tests/<archivo>.mjs; done
```

Incluye `2026-12-26T02:00:00`, `2026-12-26T05:00:00`, un día sin hora y un valor vacío.
Que pase en la zona de tu equipo no demuestra nada.
