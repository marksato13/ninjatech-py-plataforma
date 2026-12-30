# Respaldos de la base y de los adjuntos

Un contenedor propio que vuelca la base, la comprime, **verifica que el
volcado sirve** y borra los viejos. Arranca con el resto del stack de
producción.

Hasta ahora `./backups` era un punto de montaje declarado en el compose
**sin nada que escribiera dentro**.

## Qué hace, y cada cuánto

| | Por defecto | Variable |
| --- | --- | --- |
| Intervalo | 24 h | `RESPALDO_INTERVALO_HORAS` |
| Retención | 14 días | `RESPALDO_RETENCION_DIAS` |
| Destino | `./backups` del anfitrión | `RESPALDO_DESTINO` |
| Copias de adjuntos | 3 | `RESPALDO_RETENCION_ADJUNTOS` |
| Espacio libre mínimo | 2048 MB | `RESPALDO_LIBRE_MINIMO_MB` |

Hace uno **al arrancar**, además del ciclo. Si el contenedor se reinicia no
esperas 24 horas al primero, y si la configuración está mal te enteras ya.

## Las tres decisiones que hacen que esto sirva de algo

**1. La contraseña nunca va en la línea de comandos.** Va por `PGPASSWORD`,
porque los argumentos de un proceso se leen con `ps` desde cualquier otra
sesión del servidor.

**2. Cada respaldo se verifica.** Un `pg_dump` que falla a medias deja un
archivo que *parece* correcto: tiene tamaño y se abre. Se comprueban tres
cosas: que supera un tamaño mínimo, que el gzip está íntegro, y que el
volcado **termina con la marca de cierre que escribe PostgreSQL**. Esa
tercera es la que caza el truncado, que es el fallo que pasa desapercibido.

Mientras se escribe, el archivo lleva extensión `.parcial` y solo se
renombra al terminar y verificar. Si el proceso muere a mitad queda un
`.parcial` que se ignora, en vez de un `.sql.gz` roto que parece bueno.

**3. Si falla, conserva las copias anteriores.** El mensaje `verificado`
corresponde al archivo parcial. El script solo registra `OK` y limpia las
copias antiguas después de renombrarlo al archivo final. Si falla el cambio
de nombre o el destino es un directorio, informa del error y descarta el
parcial de ese intento.

## Restaurar

Probado de extremo a extremo: original y restaurada quedaron idénticas en
tablas y filas.

```bash
# 1. Ver qué hay
ls -lh backups/

# 2. Crear una base nueva. NUNCA restaurar encima de la que está en uso
#    sin haber hecho antes un volcado de esa.
docker exec ninjasec-postgres psql -U "$POSTGRES_USER" \
  -c "CREATE DATABASE ninjasec_restaurada;"

# 3. Restaurar
gzip -dc backups/ninjasec-AAAAMMDD-HHMMSS.sql.gz | \
  docker exec -i ninjasec-postgres psql -U "$POSTGRES_USER" -d ninjasec_restaurada

# 4. Comprobar que llegó todo, antes de confiar en ello
docker exec ninjasec-postgres psql -U "$POSTGRES_USER" -d ninjasec_restaurada \
  -tAc "select 'tablas='||(select count(*) from information_schema.tables where table_schema='public')||'  usuarios='||(select count(*) from users);"
```

Compara ese conteo con el de la base original. Si no cuadra, **el respaldo
no sirve y hay que saberlo antes de necesitarlo**, no después.

### Adjuntos

Cada ciclo intenta guardar además `ninjasec-adjuntos-AAAAMMDD-HHMMSS.tar.gz` con los archivos subidos. Usa la copia más cercana en hora a la de la base y comprueba las referencias tras restaurar. Las dos copias se toman en momentos distintos.

`RESPALDO_RETENCION_ADJUNTOS` debe ser un entero positivo. Si la retención no es válida o falta espacio, se omite la copia de adjuntos y se registra el error. El script solo informa `OK` y aplica la retención después de verificar el contenido y renombrar el archivo parcial. Comprueba por separado el resultado de la base y el de los adjuntos.

```bash
# En una carpeta nueva. Compara el número de archivos con el del registro.
mkdir adjuntos-restaurados
tar -xzf backups/ninjasec-adjuntos-AAAAMMDD-HHMMSS.tar.gz -C adjuntos-restaurados
find adjuntos-restaurados -type f | wc -l
```

## Comprobar que está funcionando

### Obtener la constancia semanal

En el servidor de producción, un operador con acceso autorizado a Docker
puede ejecutar este comando desde la raíz del repositorio con Python 3.10
o posterior.

```bash
python3 -I -B PY-MK/infra/respaldos/collect_receipt.py
```

El [comando](collect_receipt.py) consulta el registro de las últimas 24 horas y
lee los metadatos del archivo final con `stat` y `date`. Después consulta el
registro otra vez. Si empezó otro respaldo SQL durante la consulta, espera
a que termine y repite el comando. La vigencia se calcula al final.
El comando no reinicia el contenedor ni abre el volcado. Comprueba el destino
`/respaldos`, el mínimo predeterminado de 10 240 bytes, el tamaño exacto y la
secuencia de fechas.
Para interpretar el reloj del contenedor usa el desfase del archivo.
Si el desfase cambió durante la copia, confirma los tiempos con el operador.

Con código cero, guarda solo las tres líneas de la salida para la revisión.
Si hay un ciclo SQL posterior sin terminar, el archivo tiene 24 horas o más
o falla una consulta, el comando devuelve un error sin imprimir constancia.
Revisa el último intento antes de repetir la consulta. Este control no
comprueba la restauración ni el estado de los adjuntos.

### Comprobación manual

Para la revisión semanal, consulta las últimas 24 horas en el servidor de
producción. Los mensajes de rotación y de adjuntos pueden ocupar las últimas
líneas del registro. Filtra los de la base sin reiniciar el contenedor.

```bash
(
  set -o pipefail
  sql='ninjasec-[0-9]{8}-[0-9]{6}\.sql\.gz'
  docker logs --since 24h ninjasec-respaldos |
    grep -E "^\[[0-9: -]+\] (verificado: $sql\.parcial \([0-9]+ bytes\)|OK: /respaldos/$sql)$"
)
```

Antes de aceptar el resultado, descarta que otro intento de la base haya
empezado o fallado después. El filtro solo muestra verificaciones y éxitos.
Busca el último `OK` de un `.sql.gz` y su `verificado` anterior para el mismo
nombre con sufijo `.parcial`. Si falta una línea o falla el comando, deja la
comprobación pendiente. El `OK` de un `.tar.gz` solo corresponde a los adjuntos.

Sustituye el nombre del ejemplo por el del último `OK`, sin la ruta. Consulta
el archivo final dentro del mismo contenedor para conservar la zona horaria
del registro y obtener el tamaño exacto en bytes.

```bash
archivo=ninjasec-20261220-120000.sql.gz
docker exec -w /respaldos ninjasec-respaldos stat -c '%F | %s | %n' "$archivo"
docker exec -w /respaldos ninjasec-respaldos date -r "$archivo" -Iseconds
```

Comprueba que ambos comandos terminaron bien, que el archivo es regular
y que los bytes coinciden con los de `verificado`. La modificación debe
corresponder al mismo ciclo, entre el inicio que figura en el nombre y la
verificación. Si la fecha es futura o tiene 24 horas o más, el respaldo
queda sin acreditar.

Conserva solo las dos líneas del registro y, en la tercera, la fecha de
modificación con su desfase, los bytes y el nombre. Este ejemplo usa datos
ficticios.

```text
[2026-12-20 12:00:05] verificado: ninjasec-20261220-120000.sql.gz.parcial (70829 bytes)
[2026-12-20 12:00:06] OK: /respaldos/ninjasec-20261220-120000.sql.gz
2026-12-20T12:00:04+00:00 70829 ninjasec-20261220-120000.sql.gz
```

Para comprobar que se puede recuperar la base, sigue
la [prueba de restauración](#restaurar).

## 🔴 Lo que esto NO resuelve

**Los respaldos viven en el mismo servidor que la base.** Si ese disco
muere, o alguien borra la máquina, se van los dos juntos. Eso no es una
copia de seguridad: es una copia local.

Para que lo sea de verdad hace falta sacarlos fuera —a otro proveedor, a un
disco distinto, a donde sea que no sea esa máquina—. No está hecho, y es el
siguiente paso.

Es especialmente urgente si el despliegue va sobre una prueba gratuita: al
acabar los 90 días de Google Cloud, **los datos de Compute Engine se marcan
para borrado** y hay 30 días de gracia. Un respaldo dentro de esa misma
máquina desaparece con ella.
