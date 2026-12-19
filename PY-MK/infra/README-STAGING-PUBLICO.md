# Staging público que sigue `develop`

Una segunda copia de la plataforma, en la **misma VM** que producción, que se
actualiza sola cada vez que algo entra en `develop`. Sirve para ver los cambios
antes de publicarlos en `main`.

| | Producción | Staging público |
| --- | --- | --- |
| Rama | `main` | `develop` |
| Proyecto Compose | `ninjasec` | `ninjasec-develop` |
| Clon en la VM | `/opt/ninjasec` | `/opt/ninjasec-develop` |
| Entorno | `/opt/ninjasec/PY-MK/infra/.env` | `/etc/ninjasec-develop/staging.env` |
| Base de datos | la real | propia, con datos de demostración |
| Puertos en el anfitrión | 80 y 443 | **ninguno** |
| Acceso | login de la plataforma | **usuario y contraseña de la puerta**, luego el login |
| Despliegue | `ninjasec-actualizar.timer` | `ninjasec-develop-actualizar.timer` |

No sustituye al [staging privado](README-STAGING-PRIVADO.md), que sigue siendo
la vía para ensayos aislados en red interna.

## Cómo funciona

```
internet ─▶ Caddy de producción ─▶ ninjasec-develop-puerta ─▶ backend y frontend de staging
            certificado real          contraseña de acceso
            (sitios/staging.caddy)    (Caddyfile.staging-publico)
```

- El Caddy de producción es el único que escucha en 80 y 443. Importa los
  archivos `sitios/*.caddy` de la VM; sin ninguno, funciona como siempre.
- `puerta` es el único contenedor del staging que se asoma a la red de
  producción. Pide usuario y contraseña antes de enseñar nada, y le añade
  `noindex` para que no aparezca en buscadores.
- Base de datos, volúmenes y red del staging son propios. Google, correo y la
  GitHub App quedan vacíos: no se conecta a nada real.
- Producción y staging usan el mismo `actualizar.sh`, que revierte solo si la
  versión nueva no levanta. El del staging corre con menos prioridad de CPU.

## Qué te toca a ti, una sola vez

1. **DNS.** Crea un registro A del subdominio (por ejemplo
   `staging.tudominio.com`) con la IP pública de la VM. El puerto 443 ya está
   abierto para producción: no hace falta abrir nada más en Oracle.
2. **Publicar esta versión en `main`.** El Caddy de producción tiene que
   arrancar con la carpeta `sitios/`; viene en este cambio.
3. **Entorno del staging**, en la VM:

   ```bash
   sudo mkdir -p /etc/ninjasec-develop
   sudo cp /opt/ninjasec/PY-MK/infra/staging-publico.env.ejemplo /etc/ninjasec-develop/staging.env
   sudo chmod 600 /etc/ninjasec-develop/staging.env
   sudo nano /etc/ninjasec-develop/staging.env
   ```

   Valores **propios**, nunca los de producción. El hash de la contraseña de
   la puerta se genera con:

   ```bash
   docker run --rm caddy:2-alpine caddy hash-password --plaintext 'tu-clave'
   ```

4. **Activar:**

   ```bash
   sudo bash /opt/ninjasec/PY-MK/infra/activar-staging-publico.sh
   ```

   Comprueba lo anterior, clona `develop`, levanta el stack, siembra los
   usuarios de demostración con `SEED_PASSWORD`, deja el sitio en el Caddy de
   producción con `caddy reload` (sin cortar el servicio) y enciende el
   temporizador.

## Día a día

```bash
journalctl -u ninjasec-develop-actualizar -f          # qué se desplegó
cd /opt/ninjasec-develop/PY-MK/infra && \
  docker compose -p ninjasec-develop --env-file /etc/ninjasec-develop/staging.env \
  -f docker-compose.prod.yml -f docker-compose.staging-publico.yml ps
```

## Apagarlo

```bash
sudo systemctl disable --now ninjasec-develop-actualizar.timer
sudo rm /opt/ninjasec/PY-MK/infra/sitios/staging.caddy
docker exec ninjasec-caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
cd /opt/ninjasec-develop/PY-MK/infra && docker compose -p ninjasec-develop \
  --env-file /etc/ninjasec-develop/staging.env \
  -f docker-compose.prod.yml -f docker-compose.staging-publico.yml down
```

`down` sin `-v` conserva la base del staging. Para empezar de cero también se
borran sus volúmenes (`ninjasec-develop_*`), nunca los de `ninjasec_*`.

## Capacidad

La VM de Oracle Always Free tiene 2 OCPU y 12 GB
([decisión de staging](../../DOCUMENTOS/ESTRATEGIA/09-STAGING-MULTIPROYECTO.md)).
Una segunda copia de backend, frontend y PostgreSQL cabe en memoria, pero cada
construcción de `develop` compite por CPU con producción durante unos minutos.
Si se nota, se puede alargar `OnUnitActiveSec` del temporizador o mover el
staging a otra VM: este mismo stack funciona allí con su propio Caddy.
