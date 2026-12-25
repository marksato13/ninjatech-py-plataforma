---
name: nt-servidor
description: Rutas, permisos, organizaciones, auditoría y migraciones del backend FastAPI. Usar al tocar PY-MK/backend o al añadir una función que lea o guarde datos.
---

# Servidor

La ruta recibe y delega. Las reglas viven en `services/` del módulo.

## Acceso

Toda ruta protegida comprueba, en el servidor, estas cosas:

1. **Rol**, con `require_roles`.
2. **Organización**, siempre desde `current_user.organization_id`. Nunca desde un dato enviado.
3. **Alcance de la persona.** Busca la función que ya existe en `app/common/`: `alcance.py` (clientes, equipos, sedes), `acceso_proyecto.py`, `accesos.py` y `modulos_persona.py`.

- Lo ajeno responde **404** y no 403, para no confirmar que existe.
- Un permiso empieza en `False` y se concede. Nunca al revés.
- El filtro va en la consulta, no en Python después de leer.
- Los documentos, exportaciones, búsquedas y contadores filtran igual que las pantallas.
- El cliente nunca recibe notas internas, costes ni horas del equipo.

## Guardar

- Lo crítico se registra con `AuditService(db).record(...)`. **Esa función confirma la transacción:** usa `db.flush()` antes y llámala al final, para que el cambio y su registro entren juntos.
- Un cambio de estado comprueba desde qué estado se parte. Si dos personas pueden hacerlo a la vez, bloquea la fila con `with_for_update()`.
- Un duplicado o un estado incompatible responde 409 con un motivo en español que diga qué hacer.
- Sin contraseñas, tokens ni datos personales en los registros.

## Contrato

El CI compara la API con la anterior. Añadir campos opcionales está bien. Renombrar, quitar o cambiar tipos lo bloquea.
Si cambian las rutas, ejecuta `python scripts/matriz_de_acceso.py` y sube el resultado.

## Tabla o migración nueva

- PR propio con «[revisión especial]» en el título. Solo una a la vez en todo el plan.
- Añade, no borra. Debe poder bajar y volver a subir.
- Parte de la última: `alembic heads` debe dar una sola.
- Lleva `organization_id`, y sus claves únicas lo incluyen.
- Registra el modelo en `app/db/models/__init__.py`, `app/common/filtro_lineas.py` y `app/db/empezar_de_cero.py`.

## Pruebas obligatorias

Caso normal, cada rol que no debe poder, otra organización (404), otro cliente de la misma organización, dato no válido y estado incompatible.
Comprueba también que un intento rechazado **no cambió nada** en la base.
