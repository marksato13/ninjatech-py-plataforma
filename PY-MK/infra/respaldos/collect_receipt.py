"""Genera una constancia de tres líneas para el último ciclo SQL, sin abrir la copia."""

import re
import stat
import subprocess
import sys
from datetime import datetime, timedelta, timezone

CONTAINER = "ninjasec-respaldos"
STAMP = r"\[([0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2})\] "
SQL = r"ninjasec-([0-9]{8}-[0-9]{6})\.sql\.gz"
VERIFIED = re.compile(STAMP + rf"verificado: ({SQL})\.parcial \(([1-9][0-9]*) bytes\)")
OK = re.compile(STAMP + rf"OK: /respaldos/({SQL})")
ATTACHMENTS = re.compile(
    STAMP + r"OK: /respaldos/ninjasec-adjuntos-[0-9]{8}-[0-9]{6}\.tar\.gz \([0-9]+ archivos\)"
)


def docker(*args):
    result = subprocess.run(
        ["docker", *args], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL, check=True, timeout=30,
    )
    return result.stdout.decode("utf-8").rstrip("\r\n")


def latest_pair(logs):
    # El productor escribe primero "respaldando", luego "verificado" y por fin "OK".
    # Si otro ciclo ya empezó, no reutilizar un éxito anterior.
    pending = pair = None
    for line in logs.splitlines():
        if re.match(STAMP + r"(respaldando |respaldo fallido|el primer respaldo fallo)", line):
            pending = pair = None
        elif re.match(STAMP + "verificado:", line):
            pending = VERIFIED.fullmatch(line)
            pair = None
        elif re.match(STAMP + "OK:", line) and not ATTACHMENTS.fullmatch(line):
            complete = OK.fullmatch(line)
            pair = (pending, complete) if pending and complete and pending[2] == complete[2] else None
            pending = None
    if not pair:
        raise ValueError("Falta el último ciclo SQL completo en las últimas 24 horas.")
    return pair


def read_cycle():
    return latest_pair(docker("logs", "--since", "24h", CONTAINER))


def collect(now=None):
    verified, complete = read_cycle()
    checked_at, name, stamp, size = verified.groups()
    prefix = ("exec", "-w", "/respaldos", CONTAINER)
    # stat sin -L comprueba el archivo final, sin seguir enlaces simbólicos.
    mode, count, epoch = docker(*prefix, "stat", "-c", "%f %s %Y", name).split()
    if not stat.S_ISREG(int(mode, 16)) or count != size or not 10240 <= int(size) < 2**63:
        raise ValueError("Revisar el tipo o tamaño del archivo SQL final.")

    date = docker(*prefix, "date", "-r", name, "-Iseconds")
    # Algunas versiones de date imprimen +0000 en lugar de +00:00.
    date = re.sub(r"([+-][0-9]{2})([0-9]{2})$", r"\1:\2", date)
    modified = datetime.fromisoformat(date)
    if len(date) != 25 or modified.isoformat(timespec="seconds") != date:
        raise ValueError("Fecha sin desfase o formato inesperado.")
    if modified.timestamp() != int(epoch):
        raise ValueError("Cambió la fecha entre las lecturas.")
    # Durante stat y date pudo empezar o terminar otra copia SQL.
    last_verified, last_complete = read_cycle()
    if (last_verified[0], last_complete[0]) != (verified[0], complete[0]):
        raise ValueError("Cambió el ciclo SQL durante la consulta.")
    if now is None:
        now = datetime.now(timezone.utc)

    zone = modified.tzinfo
    start = datetime.strptime(stamp, "%Y%m%d-%H%M%S").replace(tzinfo=zone)
    checked = datetime.fromisoformat(checked_at).replace(tzinfo=zone)
    end = datetime.fromisoformat(complete[1]).replace(tzinfo=zone)
    if not start <= modified <= checked <= end <= now or now - modified >= timedelta(hours=24):
        raise ValueError("Ciclo vencido, futuro o fuera de orden.")
    return f"{verified[0]}\n{complete[0]}\n{date} {size} {name}"


def main():
    try:
        receipt = collect()
    except (OSError, ValueError, OverflowError, subprocess.SubprocessError):
        # No reenviar mensajes de Docker, registros sin filtrar ni fragmentos de la salida.
        sys.exit("Sin constancia. Revisa el acceso a Docker y el último ciclo SQL de las 24 horas.")
    print(receipt)


if __name__ == "__main__":
    main()
