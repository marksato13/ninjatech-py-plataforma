# Sitios extra del Caddy de producción

El Caddy de producción es el único que escucha en 80 y 443. Para servir otro
sitio desde la misma VM, como el staging que sigue `develop`, se deja aquí un
archivo `<nombre>.caddy` y el `Caddyfile` lo importa.

- Los `*.caddy` **no se versionan** (`.gitignore`): son de cada máquina.
- Sin ninguno, Caddy arranca igual que siempre.
- Las plantillas terminan en `.ejemplo` y no se importan.

| Archivo | Para qué |
| --- | --- |
| `staging.caddy.ejemplo` | Staging público con contraseña. Guía completa en [`../README-STAGING-PUBLICO.md`](../README-STAGING-PUBLICO.md) |
