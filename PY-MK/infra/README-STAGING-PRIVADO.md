# Staging privado con Docker Compose

Hay dos modos distintos. El staging privado persistente usa el proyecto
`ninjasec-staging`. El [ensayo local](ensayo_staging.py) crea dos proyectos
efímeros `ntqa-…`, cada uno con una red interna y cuatro volúmenes nuevos.
Los nombres y la publicación de puertos del staging persistente se eliminan
del modelo antes del arranque. No se lee un archivo `.env`.

## Controles del overlay

- El único puerto publicado es `127.0.0.1:443/tcp`. Caddy usa certificados
  locales. El único archivo montado desde el host es `Caddyfile.staging`,
  en modo de solo lectura.
- Caddy, frontend, backend y PostgreSQL comparten la red interna
  `ninjasec-staging-net`. Los cuatro volúmenes tienen nombres exclusivos.
  El backend siempre usa `postgres:5432`.
- Se elimina el servicio `respaldos` incluso al activar todos los perfiles.
  Se excluyen los montajes de respaldos, sitios y secretos de producción.
- El backend desactiva la carga de datos iniciales, Redis, Google, GitHub
  App, correo, cápsulas y fuentes de reputación. `APP_ENV=production`
  conserva las validaciones estrictas de JWT y CORS.
- Compose requiere imágenes locales para todos los servicios. El overlay
  elimina ambos bloques `build` y desactiva las descargas automáticas.

Las antiguas variables `STAGING_BIND_ADDRESS`, `STAGING_BACKUP_PATH`,
`STAGING_SMTP_*` y `STAGING_RECOVERY_ORIGIN` ya no tienen efecto.

## Validación estática sin credenciales

La prueba requiere Python y Docker Compose compatible con `!reset` y
`!override`. Ejecútala desde `PY-MK/infra`.

```sh
python -B -m unittest discover -s tests -p test_staging_privado.py -v
```

La prueba ejecuta únicamente `compose config` con variables sintéticas,
un archivo de entorno nulo y todos los perfiles. Fusiona primero
`docker-compose.prod.yml` y después `docker-compose.staging.yml`. No carga
archivos `.env` ni imprime credenciales ni inicia servicios. Se incluyen
valores externos ficticios para detectar si el modelo vuelve a heredarlos.

## Contrato de un ensayo posterior

Usar un entorno de proceso limpio y valores exclusivos del ensayo. Nunca
copiar archivos de producción ni mostrar el modelo resuelto con credenciales.

- `STAGING_BACKEND_IMAGE` y `STAGING_FRONTEND_IMAGE` identifican las imágenes
  de la versión seleccionada mediante `repositorio@sha256:…`. Compose exige
  ambas referencias. [El selector de versiones](ensayos/versiones.py) valida
  los digests del manifiesto y emite las dos asignaciones para cada etapa.
  Verificar que el frontend se compiló con `NEXT_PUBLIC_API_URL=/api/v1`
  y `NEXT_PUBLIC_RECOVERY_EMAIL_ENABLED=false`.
- `STAGING_HOSTNAME` debe resolver al loopback del host y
  `STAGING_CORS_ORIGINS` debe contener solo su origen HTTPS exacto.
  Declarar también `DOMAIN` y `CORS_ORIGINS` con sus respectivos valores
  locales porque Compose interpola la base antes de aplicar el overlay.
- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` y `JWT_SECRET_KEY`
  deben ser exclusivos del staging.

Antes de arrancar, comprobar el firewall, la disponibilidad local de las
imágenes, el SHA validado por CI y que los volúmenes estén vacíos o contengan
solo datos sintéticos del ensayo. Conservar los volúmenes. No restaurar ni
migrar bases con datos existentes.

## Ensayo integrado de recuperación y reversión

Ejecutar desde `PY-MK/infra` en un motor Docker local. Se admiten Docker
Desktop para Windows en `desktop-linux` y el socket local de Linux en
`default`. Usar Python 3.11 o posterior, Docker Compose con `!override`
y las imágenes locales `postgres:16-alpine` y `caddy:2-alpine`.

### Preparar una sola vez

Usar dos revisiones Git ya revisadas con la misma cabeza de Alembic.
Para reproducir el par de prueba, guardar este bloque como script de Python
temporal fuera del repositorio y ejecutarlo desde esta carpeta. Solo esta
etapa de compilación necesita acceso a los proveedores de dependencias.
`git archive` toma los árboles versionados de cada commit. Los archivos
locales y las credenciales del operador quedan fuera del contexto.

```python
import subprocess as sp
import os

context = "desktop-linux" if os.name == "nt" else "default"
for short in ("6361f99", "3a5e9bf"):
    sha = sp.check_output(["git", "rev-parse", short], text=True).strip()
    for service in ("backend", "frontend"):
        source = sp.check_output(["git", "archive", "--format=tar", f"{sha}:PY-MK/{service}"])
        cmd = ["docker", "--context", context, "build", "--label",
               f"org.opencontainers.image.revision={sha}", "-t", f"nt-p0-local-{service}:{short}"]
        if service == "frontend":
            cmd += ["--build-arg", "NEXT_PUBLIC_API_URL=/api/v1",
                    "--build-arg", "NEXT_PUBLIC_RECOVERY_EMAIL_ENABLED=false"]
        sp.run([*cmd, "-"], input=source, check=True)
```

### Ejecutar con datos sintéticos

```sh
python -B -X utf8 -m unittest discover -s tests
python -B -X utf8 ensayo_staging.py 6361f99 3a5e9bf 20261222_14
```

1. El programa resuelve los identificadores inmutables, coteja las etiquetas
   con el SHA completo y consulta Alembic en ambas imágenes sin red. Una
   revisión distinta exige su propio plan de compatibilidad. No hay
   migración descendente automática.
2. La versión anterior inicia con una base vacía, aplica sus migraciones
   y carga dos organizaciones ficticias mediante el ORM. Cada documento
   tiene una versión actual y otra con adjunto histórico. Los cuatro
   archivos se llaman igual y tienen el mismo tamaño.
3. Se detienen proxy, frontend y API antes del corte. Se empaquetan el
   volcado lógico de PostgreSQL comprimido, el tar de `/data/uploads` y
   un manifiesto con revisión, relaciones, tamaños y SHA-256. El paquete
   permanece en memoria y se elimina el primer laboratorio.
4. El segundo laboratorio comprueba el manifiesto antes de escribir,
   exige destinos vacíos y restaura el SQL en una transacción. Solo se
   copian rutas y bytes de la muestra. Si falla una parte se descarta
   todo el laboratorio. No existe una transacción común entre disco y SQL.
5. Se inicia la candidata y se vuelve a la anterior sobre los mismos
   volúmenes restaurados. Cada paso comprueba las dos imágenes activas,
   revisión, HTTPS con la CA local de Caddy, salud interna, ingreso y
   configuración de Google desactivada. Contrasta las filas y los bytes
   con el manifiesto antes de retirar los recursos propios. Una instancia
   de prueba del router, con identidades sintéticas y transacciones de
   lectura, comprueba las descargas y los historiales de ambas organizaciones
   para `admin` y `super_admin`. La prueba del router no verifica el inicio de
   sesión ni los filtros que se añaden al autenticar a una persona real.

**Límites.** Las duraciones de esta muestra pequeña sirven para detectar
regresiones en QA. No establecen un objetivo de recuperación del servicio.
El paquete sintético comprueba integridad frente a errores accidentales.
No admite archivos externos ni incluye llaves, usuarios o respaldos de
clientes. La tarea programada en `respaldos/respaldar.sh` sigue cubriendo
solo PostgreSQL. Para disponer de copias duraderas de archivos hace falta
coordinar el corte con los escritores reales, proteger las dos copias
fuera del host, definir retención y probar un volumen representativo.

**Si se interrumpe el proceso.** Consultar los recursos con el filtro
`label=com.docker.compose.project=<ntqa-…>` y el nombre exacto que imprimió
el ensayo. Revisar el resultado antes de limpiar únicamente ese proyecto.
Nunca usar limpieza global ni borrar los volúmenes de staging persistente.
