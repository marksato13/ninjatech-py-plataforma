#!/bin/sh
# Respaldo de PostgreSQL para NinjaSec.
#
# Hasta ahora `./backups` era un punto de montaje vacio: estaba declarado en
# el compose y no habia nada que escribiera dentro. Esto es lo que escribe.
#
# Corre dentro de un contenedor propio, en bucle, no como cron del anfitrion:
# asi viaja con el compose y funciona igual en cualquier maquina, sin que
# nadie tenga que acordarse de configurar nada en el servidor.
#
# Tres decisiones que hacen que esto sirva de algo:
#
#  1. LA CONTRASENA NUNCA VA EN LA LINEA DE COMANDOS. Se pasa por PGPASSWORD,
#     porque los argumentos de un proceso se leen con `ps` desde cualquier
#     otra sesion del servidor.
#
#  2. CADA RESPALDO SE VERIFICA. Un pg_dump que falla a medias deja un
#     archivo que PARECE correcto: tiene tamano y se abre. Aqui se comprueba
#     que el gzip esta integro y que el volcado termina con la linea que
#     PostgreSQL escribe al acabar. Un respaldo que nadie verifico no es un
#     respaldo, es un archivo.
#
#  3. SI FALLA, GRITA Y NO BORRA NADA. La limpieza de antiguos solo corre
#     despues de un respaldo nuevo verificado. Asi un fallo repetido nunca
#     te deja sin ninguno.

set -eu

DESTINO="${RESPALDO_DESTINO:-/respaldos}"
RETENCION_DIAS="${RESPALDO_RETENCION_DIAS:-14}"
INTERVALO_HORAS="${RESPALDO_INTERVALO_HORAS:-24}"

# Los archivos que suben los usuarios. Pesan mas que la base: se guardan menos
# copias y nunca se escribe si el disco quedaria justo.
ADJUNTOS="${RESPALDO_ADJUNTOS:-/adjuntos}"
RETENCION_ADJUNTOS="${RESPALDO_RETENCION_ADJUNTOS:-3}"
LIBRE_MINIMO_MB="${RESPALDO_LIBRE_MINIMO_MB:-2048}"

# El tamano minimo que se considera plausible. Un volcado de NinjaSec vacio
# ronda los 30 KB comprimido; por debajo de 10 KB algo fue mal.
MINIMO_BYTES="${RESPALDO_MINIMO_BYTES:-10240}"

registro() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"
}

fallo() {
    registro "ERROR: $*"
    return 1
}

verificar() {
    # Devuelve 0 solo si el archivo es un respaldo utilizable.
    #
    # La variable se llama _ruta y no `archivo` a proposito: POSIX sh no
    # tiene `local`, asi que una asignacion aqui dentro PISA la del
    # llamador. La primera version usaba `archivo` y por eso el `mv`
    # renombraba el archivo sobre si mismo: el .parcial nunca se quitaba y
    # el respaldo quedaba invisible para la limpieza. Lo caza la prueba de
    # abajo, no la lectura.
    _ruta="$1"

    [ -f "$_ruta" ] || { fallo "no se creo $_ruta"; return 1; }

    _tamano=$(wc -c < "$_ruta")
    if [ "$_tamano" -lt "$MINIMO_BYTES" ]; then
        fallo "$_ruta pesa $_tamano bytes, menos del minimo $MINIMO_BYTES"
        return 1
    fi

    if ! gzip -t "$_ruta" 2>/dev/null; then
        fallo "$_ruta esta corrupto: gzip no lo puede leer"
        return 1
    fi

    # pg_dump escribe esta linea al terminar. Si no esta, el volcado se
    # corto a mitad -- y ese es el caso que pasa desapercibido, porque el
    # archivo existe y pesa.
    if ! gzip -dc "$_ruta" | tail -5 | grep -q 'PostgreSQL database dump complete'; then
        fallo "$_ruta esta truncado: le falta la marca de cierre de pg_dump"
        return 1
    fi

    registro "verificado: $(basename "$_ruta") ($_tamano bytes)"
    return 0
}

respaldar() {
    marca=$(date '+%Y%m%d-%H%M%S')
    archivo="$DESTINO/ninjasec-$marca.sql.gz"
    parcial="$archivo.parcial"

    registro "respaldando $POSTGRES_DB desde $PGHOST..."

    # Se escribe con extension .parcial y se renombra al final. Si el
    # proceso muere a mitad, queda un .parcial que la verificacion ignora,
    # en vez de un .sql.gz roto que parece bueno.
    if ! PGPASSWORD="$POSTGRES_PASSWORD" pg_dump \
            --host="$PGHOST" \
            --username="$POSTGRES_USER" \
            --dbname="$POSTGRES_DB" \
            --no-owner --no-privileges --clean --if-exists \
            2>/tmp/pg_dump.err | gzip -9 > "$parcial"; then
        registro "ERROR: pg_dump fallo"
        sed 's/^/    /' /tmp/pg_dump.err || true
        rm -f "$parcial"
        return 1
    fi

    if ! verificar "$parcial"; then
        rm -f "$parcial"
        return 1
    fi

    # El llamador comprueba el retorno de respaldar, por lo que set -e no basta.
    # Si el destino es un directorio, mv dejaría el parcial dentro y daría éxito.
    if [ -d "$archivo" ] || ! mv "$parcial" "$archivo"; then
        rm -f "$parcial"
        fallo "no se pudo guardar el respaldo SQL en $archivo"
        return 1
    fi
    registro "OK: $archivo"

    # La limpieza solo despues de un respaldo nuevo y verificado.
    borrados=$(find "$DESTINO" -name 'ninjasec-*.sql.gz' -type f \
                 -mtime "+$RETENCION_DIAS" -print -delete | wc -l)
    [ "$borrados" -gt 0 ] && registro "borrados $borrados respaldos de mas de $RETENCION_DIAS dias"

    total=$(find "$DESTINO" -name 'ninjasec-*.sql.gz' -type f | wc -l)
    registro "hay $total respaldos en $DESTINO"
    return 0
}

respaldar_adjuntos() {
    # Va aparte de la base: si esto falla, el respaldo de la base ya esta hecho.
    [ -d "$ADJUNTOS" ] || { registro "sin carpeta de adjuntos: nada que copiar"; return 0; }

    # Una retencion invalida no debe borrar las copias que ya existen.
    if ! [ "$RETENCION_ADJUNTOS" -gt 0 ] 2>/dev/null; then
        fallo "RESPALDO_RETENCION_ADJUNTOS debe ser un entero positivo"
        return 1
    fi

    _cuantos=$(find "$ADJUNTOS" -type f | wc -l)
    if [ "$_cuantos" -eq 0 ]; then
        registro "todavia no hay adjuntos"
        return 0
    fi

    # Se supone el peor caso, que no comprima nada. Llenar el disco tumbaria la base.
    _pesan=$(du -sk "$ADJUNTOS" | cut -f1)
    _libre=$(df -Pk "$DESTINO" | tail -1 | awk '{print $4}')
    if [ "$_libre" -lt $((_pesan + LIBRE_MINIMO_MB * 1024)) ]; then
        fallo "no se copian los adjuntos: pesan $((_pesan / 1024)) MB y quedan $((_libre / 1024)) MB libres"
        return 1
    fi

    _copia="$DESTINO/ninjasec-adjuntos-$(date '+%Y%m%d-%H%M%S').tar.gz"
    if ! tar -czf "$_copia.parcial" -C "$ADJUNTOS" . 2>/tmp/tar.err; then
        sed 's/^/    /' /tmp/tar.err || true
        rm -f "$_copia.parcial"
        fallo "no se pudieron copiar los adjuntos"
        return 1
    fi

    # Se lee entera y se cuenta. Pueden ser mas si alguien subio un archivo mientras
    # tanto, nunca menos.
    # Capturar primero el estado de tar: un listado parcial tambien puede tener
    # tantas entradas como el recuento inicial.
    if ! _entradas=$(tar -tzf "$_copia.parcial" 2>/dev/null); then
        rm -f "$_copia.parcial"
        fallo "no se pudo leer la copia de adjuntos"
        return 1
    fi
    _dentro=$(printf '%s\n' "$_entradas" | awk 'NF && !/\/$/ { n++ } END { print n+0 }')
    unset _entradas
    if ! gzip -t "$_copia.parcial" 2>/dev/null || [ "$_dentro" -lt "$_cuantos" ]; then
        rm -f "$_copia.parcial"
        fallo "la copia de adjuntos no esta completa: $_dentro de $_cuantos"
        return 1
    fi
    if [ -d "$_copia" ] || ! mv "$_copia.parcial" "$_copia"; then
        rm -f "$_copia.parcial"
        fallo "no se pudo guardar la copia de adjuntos"
        return 1
    fi
    registro "OK: $_copia ($_dentro archivos)"

    # El nombre lleva la fecha: el orden alfabetico es el de antiguedad.
    ls -1 "$DESTINO"/ninjasec-adjuntos-*.tar.gz | sort -r | awk -v conservar="$RETENCION_ADJUNTOS" 'NR > conservar' | while read -r _vieja; do
        if rm -f "$_vieja"; then
            registro "borrada la copia antigua $(basename "$_vieja")"
        else
            fallo "no se pudo borrar la copia antigua $(basename "$_vieja")"
        fi
    done
    return 0
}

# ---------------------------------------------------------------------------

mkdir -p "$DESTINO"

registro "respaldos de NinjaSec en marcha"
registro "  destino:   $DESTINO"
registro "  retencion: $RETENCION_DIAS dias"
registro "  intervalo: $INTERVALO_HORAS horas"

# Una vez al arrancar: si el contenedor se reinicia, no esperas 24 horas al
# primer respaldo. Y si la configuracion esta mal, te enteras ahora.
if ! respaldar; then
    registro "el primer respaldo fallo. Revisa la configuracion."
fi
respaldar_adjuntos || registro "adjuntos sin copiar. Revisa el espacio y los permisos."

while true; do
    sleep $((INTERVALO_HORAS * 3600))
    respaldar || registro "respaldo fallido; se reintenta en $INTERVALO_HORAS horas"
    respaldar_adjuntos || registro "adjuntos sin copiar; se reintenta en $INTERVALO_HORAS horas"
done
