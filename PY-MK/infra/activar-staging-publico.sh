#!/usr/bin/env bash
# Activa el staging público que sigue `develop`, en la VM de producción.
#
#   sudo bash activar-staging-publico.sh
#
# Repetible: si ya está activo, actualiza y no rompe nada.
#
# Antes de ejecutarlo (README-STAGING-PUBLICO.md):
#   - un registro DNS del subdominio apuntando a esta VM;
#   - /etc/ninjasec-develop/staging.env rellenado a partir de
#     staging-publico.env.ejemplo, con permisos 600;
#   - producción en marcha con una versión que ya trae `sitios/`.
#
# Qué hace, en orden:
#   1. Comprueba esas tres cosas y se detiene si falta alguna.
#   2. Clona el repositorio en /opt/ninjasec-develop, en la rama develop.
#   3. Levanta el stack `ninjasec-develop` (sin puertos propios).
#   4. La primera vez, siembra los usuarios de demostración con SEED_PASSWORD.
#   5. Deja el sitio en el Caddy de producción y lo recarga sin cortar el servicio.
#   6. Enciende el temporizador que despliega develop cada 5 minutos.
#
# No toca la base de datos ni los volúmenes de producción.

set -euo pipefail

REPO="${NINJASEC_REPO:-https://github.com/marksato13/ninjatech-py-plataforma.git}"
DESTINO=/opt/ninjasec-develop
PRODUCCION="${NINJASEC_PRODUCCION:-/opt/ninjasec}"
ENTORNO=/etc/ninjasec-develop/staging.env
RED="${STAGING_RED_PRODUCCION:-ninjasec_ninjasec-net}"
COMPOSE="docker compose -p ninjasec-develop --env-file $ENTORNO -f docker-compose.prod.yml -f docker-compose.staging-publico.yml"

[ "$(id -u)" -eq 0 ] || { echo "Ejecuta con sudo."; exit 1; }

echo "== 1. requisitos"
[ -f "$ENTORNO" ] || { echo "Falta $ENTORNO. Cópialo de staging-publico.env.ejemplo y rellénalo."; exit 1; }
chmod 600 "$ENTORNO"
dominio=$(sed -n 's/^STAGING_DOMINIO=//p' "$ENTORNO" | tr -d "'\" ")
[ -n "$dominio" ] && [ "$dominio" != "staging.example.com" ] || { echo "Pon tu subdominio en STAGING_DOMINIO."; exit 1; }
grep -q "REEMPLAZA" "$ENTORNO" && { echo "Genera STAGING_CLAVE_HASH con caddy hash-password."; exit 1; }
docker network inspect "$RED" >/dev/null 2>&1 || { echo "No encuentro la red de producción $RED. ¿Está levantada?"; exit 1; }
docker exec ninjasec-caddy test -d /etc/caddy/sitios 2>/dev/null || {
    echo "El Caddy de producción aún no monta sitios/. Hace falta publicar en main la versión que lo trae."
    exit 1
}

echo "== 2. clon de develop en $DESTINO"
if [ ! -d "$DESTINO/.git" ]; then
    git clone --branch develop "$REPO" "$DESTINO"
else
    git -C "$DESTINO" fetch --quiet origin develop
    git -C "$DESTINO" merge --ff-only --quiet origin/develop
fi

echo "== 3. stack ninjasec-develop"
cd "$DESTINO/PY-MK/infra"
$COMPOSE up -d --build

echo "   esperando a que el backend esté sano..."
for _ in $(seq 1 60); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' ninjasec-develop-backend 2>/dev/null)" = "healthy" ] && break
    sleep 5
done

echo "== 4. siembra de demostración (solo la primera vez)"
MARCA=/etc/ninjasec-develop/.sembrado
if [ ! -f "$MARCA" ]; then
    if $COMPOSE exec -T backend python -c \
        "from app.db.session import SessionLocal; from app.db.seed import seed_initial_data; seed_initial_data(SessionLocal())"; then
        touch "$MARCA"
    else
        echo "   No se pudo sembrar. Revisa SEED_PASSWORD en $ENTORNO y vuelve a ejecutar."
    fi
else
    echo "   ya sembrado"
fi

echo "== 5. sitio en el Caddy de producción"
SITIO="$PRODUCCION/PY-MK/infra/sitios/staging.caddy"
sed "s/^staging\.example\.com {/$dominio {/" "$DESTINO/PY-MK/infra/sitios/staging.caddy.ejemplo" > "$SITIO"
docker exec ninjasec-caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile

echo "== 6. despliegue continuo de develop"
cp "$DESTINO/PY-MK/infra/ninjasec-develop-actualizar.service" "$DESTINO/PY-MK/infra/ninjasec-develop-actualizar.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now ninjasec-develop-actualizar.timer

echo
echo "Listo: https://$dominio"
echo "Primero pide el usuario y la contraseña de la puerta; después, el login de la plataforma."
echo "Registro del despliegue: journalctl -u ninjasec-develop-actualizar -f"
