# Contrato de staging privado

El overlay `docker-compose.staging.yml` se aplica sobre `docker-compose.prod.yml`.
Compose asigna nombres por proyecto a los contenedores, la red interna y
los cuatro volúmenes persistentes. Cada entorno requiere su propio proyecto.

- Caddy solo publica HTTPS por TCP en el bucle local. `STAGING_HTTPS_PORT`
  admite un puerto libre y usa 443 por defecto. `STAGING_HOSTNAME` identifica
  el host local y `STAGING_CORS_ORIGINS` contiene el origen HTTPS exacto,
  incluido el puerto si difiere de 443. La base requiere también `DOMAIN`
  y `CORS_ORIGINS` con los valores locales correspondientes.
- `STAGING_BACKEND_IMAGE` y `STAGING_FRONTEND_IMAGE` deben identificar
  imágenes locales verificadas por digest. Compose exige ambas referencias
  y desactiva la compilación y las descargas automáticas.
- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` y `JWT_SECRET_KEY`
  son exclusivos del entorno. PostgreSQL solo acepta tráfico interno.
  La imagen del backend prepara `/data/uploads` para el usuario `app`
  en volúmenes nuevos. Los permisos existentes se conservan.
- Solo se monta desde el host `Caddyfile.staging` en modo de lectura.
  Quedan desactivados el servicio de respaldos, la carga de datos iniciales,
  el correo y las integraciones externas.

## Validación

Desde `PY-MK/infra`, con Python 3.12 y Compose compatible con `!override`
y `!reset`, ejecuta `python -B -m unittest discover -s tests -v`.
La batería usa entradas ficticias y no levanta servicios. Comprueba que
dos proyectos mantengan sus recursos separados, que las imágenes se
seleccionen por digest y que se rechacen paquetes incompletos o alterados.

El validador en memoria requiere una huella de referencia obtenida por un
canal de confianza. Quien lo utilice debe comprobar además el origen del
SQL, el significado del inventario y el espacio disponible. Los procedimientos,
las credenciales y los resultados de cada entorno se mantienen en privado.
