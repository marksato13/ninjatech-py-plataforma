---
name: nt-pruebas
description: Escribir y ejecutar pruebas de NinjaTech Plataforma y leer su CI. Usar en toda tarea con código, antes de darla por terminada y cuando un PR salga en rojo.
---

# Pruebas

Una prueba sirve si falla cuando el código está mal. Compruébalo: rompe la línea a propósito y mira que falle.

## Web, desde `PY-MK/frontend`

- Son archivos `tests/*.mjs` con `node:test`. Copia la forma de uno parecido: `comercial-catalogo.mjs` carga una pantalla con sus piezas reales y simula la API.
- Busca los controles por su nombre visible, no por clases.
- Cubre lo que pide la aceptación, un fallo de red y su recuperación.
- No debilites ni borres una prueba para que pase. Si el comportamiento cambió a propósito, explícalo en el PR.

```bash
npm ci
npx tsc --noEmit
npx eslint . --max-warnings 0
npm test
NEXT_PUBLIC_API_URL=/api/v1 npm run build
```

## Servidor, desde `PY-MK/backend`

- `tests/conftest.py` da `db`, `http_client`, `seed_data`, `admin_token` y `collaborator_token`. Para otra organización mira `test_alcance_por_cliente.py`.
- Ejecuta las pruebas del módulo: `PYTHONPATH=. pytest -q tests/test_<modulo>.py`.
- La batería completa tarda más de diez minutos. La ejecuta el CI.

## Datos

Siempre inventados, con correos `@example.com`. Nada de clientes reales, `.env` ni claves.

## Si el CI falla

1. Lee el registro del trabajo que falló antes de cambiar nada.
2. Reprodúcelo en local.
3. Corrige la causa en la misma rama. No desactives la comprobación ni repitas hasta que salga verde.

Si falla algo ajeno a tu cambio, por ejemplo un aviso de seguridad de una dependencia, dilo en el PR.

## Informar

Cada comprobación se escribe como **pasó**, **falló** o **no se ejecutó**, con el motivo. Lo que no corriste no está en verde.
