"""Ensayo local A → respaldo → B restaurada → A. Nunca usa un .env ni un host del operador."""
import argparse
from hashlib import sha256
import json
import re
import time

from ensayos import adjuntos
from ensayos.laboratorio import DOCKER, INFRA, comprobar_motor, ejecutar, identificador, laboratorio
from ensayos.paquete import Paquete, comparar, empaquetar
from ensayos.versiones import validate_manifest

PSQL = ("psql", "-X", "-qAt", "-U", "ensayo", "-d", "ensayo", "-v", "ON_ERROR_STOP=1")
TAR = ("tar", "-C", "/data/uploads", "-cf", "-", ".")
PREPARAR_VOLUMEN = """
import os, pathlib, pwd
ruta = pathlib.Path('/data/uploads')
if any(ruta.iterdir()) or not any(
    line.split()[4] == str(ruta) for line in pathlib.Path('/proc/self/mountinfo').read_text().splitlines()
):
    raise RuntimeError('Se requiere un volumen de adjuntos nuevo')
app = pwd.getpwnam('app')
os.chown(ruta, app.pw_uid, app.pw_gid)
"""
SONDA = """
import http.client, json, ssl, sys, time
ctx = ssl.create_default_context(cadata=sys.stdin.read())
for ruta in ['/health', '/login', '/api/v1/auth/google/config', 'interno']:
    for intento in range(12):
        try:
            if ruta == 'interno':
                c = http.client.HTTPConnection('127.0.0.1', 8024, timeout=4)
            else:
                c = http.client.HTTPSConnection('staging.test', context=ctx, timeout=4)
            c.request('GET', '/health' if ruta == 'interno' else ruta)
            r = c.getresponse()
            body = r.read()
            if r.status == 200:
                break
        except OSError:
            if intento == 11:
                raise
        finally:
            c.close()
        time.sleep(1)
    else:
        raise ValueError(ruta + ' no devolvió 200')
    if ruta == '/health' and body.strip() != b'ok':
        raise ValueError('Respuesta inesperada del proxy')
    if ruta == 'interno' and json.loads(body)['status'] != 'ok':
        raise ValueError('Backend no saludable')
    if ruta == '/login' and b'<html' not in body.lower():
        raise ValueError('Falta el HTML del ingreso')
    if ruta.endswith('config') and json.loads(body)['enabled'] is not False:
        raise ValueError('Proveedor externo activo')
"""
LEER = """
from app.common.storage import storage
for key, expected in ARCHIVOS.items():
    if storage.resolve(key).read_bytes() != expected:
        raise ValueError('Contenido de documento distinto')
"""


def release(revision, esquema):
    if not re.fullmatch(r"[a-f0-9]{7,40}", revision):
        raise ValueError("Usa un SHA local de Git")
    sha = ejecutar(["git", "rev-parse", "--verify", revision + "^{commit}"]).decode().strip()
    result = {"sha": sha, "esquema": esquema}
    for servicio in ("backend", "frontend"):
        imagen = identificador(f"nt-p0-local-{servicio}:{sha[:7]}")
        origen = ejecutar([*DOCKER, "image", "inspect", "--format",
                           '{{index .Config.Labels "org.opencontainers.image.revision"}}', imagen])
        if origen.decode().strip() != sha:
            raise ValueError("La revisión declarada por la imagen difiere del commit")
        result[servicio] = imagen
    revision_imagen = ejecutar([
        *DOCKER, "run", "--rm", "--pull", "never", "--network", "none",
        "--entrypoint", "python", result["backend"], "-c",
        "from alembic.config import Config; from alembic.script import ScriptDirectory; "
        "print(ScriptDirectory.from_config(Config('alembic.ini')).get_current_head())",
    ]).decode().strip()
    if revision_imagen != esquema:
        raise ValueError("El head de Alembic de la imagen difiere del esquema esperado")
    return result


def variables(version):
    return {f"STAGING_{k.upper()}_IMAGE": version[k] for k in ("frontend", "backend")}


def consulta(lab, sql):
    return lab.exec("postgres", *PSQL, entrada=sql.encode()).decode().strip()


def inventario(lab):
    return [json.loads(fila) for fila in consulta(lab, adjuntos.SQL_INVENTARIO).splitlines()]


def comprobar(lab, fase, version):
    lab.verificar_imagenes(variables(version))
    ca = lab.exec("caddy", "cat", "/data/caddy/pki/authorities/local/root.crt")
    lab.exec("backend", "python", "-c", SONDA, entrada=ca)
    esquema = consulta(lab, "SELECT version_num FROM alembic_version;")
    if esquema != version["esquema"]:
        raise ValueError("Revisión Alembic inesperada: " + esquema)
    print(f"{fase} {version['sha'][:7]}: imágenes verificadas, esquema {esquema}, "
          "HTTPS /health /login /api/v1/auth/google/config e interno /health 200", flush=True)


def cargar_archivos(lab, tar):
    lab.auxiliar("python", "-c", PREPARAR_VOLUMEN, root=True)
    lab.auxiliar("tar", "-C", "/data/uploads", "--no-same-owner", "-xf", "-", entrada=tar)


def descargas(lab):
    prueba = (INFRA / "ensayos" / "descargas.py").read_bytes()
    salida = lab.exec("backend", "python", "-", entrada=prueba + b"\nprint(probar_descargas())\n")
    print("Permisos del router", salida.decode().strip(), flush=True)


def capturar(version):
    with laboratorio() as lab:
        lab.seleccionar(variables(version))
        lab.iniciar()
        comprobar(lab, "Anterior", version)
        origen = (INFRA / "ensayos" / "adjuntos.py").read_bytes()
        lab.exec("backend", "python", "-", entrada=origen + b"\npreparar_orm()\n")
        cargar_archivos(lab, empaquetar(adjuntos.ARCHIVOS))
        lab.exec("backend", "python", "-", entrada=origen + LEER.encode())
        # Sin ingreso, API ni otros escritores al tomar ambos componentes del corte.
        lab.compose("stop", "caddy", "frontend", "backend")
        filas = inventario(lab)
        sql = lab.exec("postgres", "pg_dump", "-U", "ensayo", "--no-owner",
                       "--no-privileges", "ensayo")
        paquete = Paquete.crear(sql, lab.auxiliar(*TAR), filas, version["esquema"])
        print("Corte verificado: PostgreSQL + 4 archivos de 2 organizaciones", flush=True)
        return paquete


def restaurar(lab, paquete, huella, version):
    sql, archivos = paquete.abrir(huella, version["esquema"])
    lab.iniciar("postgres")
    if consulta(lab, "SELECT count(*) FROM pg_catalog.pg_tables WHERE schemaname='public';") != "0":
        raise ValueError("Destino de restauración ocupado")
    cargar_archivos(lab, archivos)
    lab.exec("postgres", *PSQL, "--single-transaction", "-f", "-", entrada=sql)
    comparar(paquete, inventario(lab), lab.auxiliar(*TAR))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("anterior")
    parser.add_argument("candidata")
    parser.add_argument("esquema", help="Revisión Alembic esperada en ambos commits")
    args = parser.parse_args()
    comprobar_motor()
    versiones = validate_manifest(json.dumps({
        clave: release(getattr(args, clave), args.esquema)
        for clave in ("anterior", "candidata")
    }).encode(), local=True)
    print(json.dumps(versiones, sort_keys=True), flush=True)
    anterior, candidata = versiones["anterior"], versiones["candidata"]
    paquete = capturar(anterior)
    huella = sha256(paquete.manifiesto).hexdigest()
    origen = (INFRA / "ensayos" / "adjuntos.py").read_bytes()
    with laboratorio() as lab:
        lab.seleccionar(variables(candidata))
        inicio = time.monotonic()
        restaurar(lab, paquete, huella, candidata)
        for fase, version in (("Candidata", candidata), ("Reversión", anterior)):
            lab.seleccionar(variables(version))
            lab.iniciar()
            comprobar(lab, fase, version)
            comparar(paquete, inventario(lab), lab.exec("backend", *TAR))
            lab.exec("backend", "python", "-", entrada=origen + LEER.encode())
            descargas(lab)
            print(f"{fase}: 4/4 archivos y vínculos íntegros en {time.monotonic()-inicio:.1f} s",
                  flush=True)
            inicio = time.monotonic()
    print("OK: A → B → A sin reconstrucción ni publicación de puertos")


if __name__ == "__main__":
    main()
