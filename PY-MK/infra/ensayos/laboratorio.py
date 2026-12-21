"""Compose local de vida corta. Sin dirección remota, puertos ni recursos compartidos."""
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import tempfile

INFRA = Path(__file__).resolve().parents[1]
CONTEXTO = "desktop-linux" if os.name == "nt" else "default"
DOCKER = ["docker", "--context", CONTEXTO]
HOST = "staging.test"
SERVICIOS = {"postgres", "caddy", "backend", "frontend"}
VOLUMENES = {"postgres_data", "uploads_data", "caddy_data", "caddy_config"}


def ejecutar(cmd, *, entrada=b"", env=None):
    entorno = {k: os.environ[k] for k in (
        "PATH", "SystemRoot", "TEMP", "TMP", "USERPROFILE", "HOME",
        "LOCALAPPDATA", "APPDATA", "ProgramData", "ProgramFiles", "COMSPEC",
    ) if k in os.environ}
    entorno.update(COMPOSE_DISABLE_ENV_FILE="1", **(env or {}))
    p = subprocess.run(cmd, cwd=INFRA, env=entorno, input=entrada,
                       capture_output=True, timeout=480)
    if p.returncode:
        # Nunca imprimir el modelo completo ni las variables de entorno.
        mensaje = p.stderr.decode(errors="replace")
        mensaje = re.sub(r"[a-f0-9]{48,}", "[omitido]", mensaje)
        raise RuntimeError(mensaje[-1200:])
    return p.stdout


def comprobar_motor():
    host = ejecutar([*DOCKER, "context", "inspect", CONTEXTO, "--format",
                     "{{.Endpoints.docker.Host}}"]).decode().strip()
    esperado = ("npipe:////./pipe/dockerDesktopLinuxEngine" if os.name == "nt"
                else "unix:///var/run/docker.sock")
    if host != esperado:
        raise RuntimeError("El ensayo requiere un motor Docker local")


def identificador(referencia):
    valor = ejecutar([*DOCKER, "image", "inspect", "--format", "{{.Id}}", referencia])
    imagen = valor.decode().strip()
    if not re.fullmatch("sha256:[0-9a-f]{64}", imagen):
        raise ValueError("Identificador de imagen inválido")
    return imagen


def aislar(modelo, nombre):
    if not re.fullmatch("ntqa-[0-9a-f]{20}", nombre) or modelo["name"] != nombre:
        raise ValueError("Proyecto no efímero")
    if (set(modelo["services"]) != SERVICIOS or set(modelo["volumes"]) != VOLUMENES
            or set(modelo["networks"]) != {"ninjasec-net"}
            or not modelo["networks"]["ninjasec-net"].get("internal")
            or modelo.get("configs") or modelo.get("secrets")):
        raise ValueError("Infraestructura inesperada")
    modelo["networks"] = {"ninjasec-net": {"internal": True}}
    modelo["volumes"] = {k: {} for k in VOLUMENES}
    for clave, servicio in modelo["services"].items():
        if (any(k in servicio for k in ("build", "devices", "network_mode", "pid", "ipc",
                                        "volumes_from", "use_api_socket", "cap_add"))
                or servicio.get("privileged") or servicio["pull_policy"] != "never"):
            raise ValueError("Servicio fuera del contrato de QA")
        servicio.pop("container_name", None)
        servicio.pop("ports", None)
        servicio["restart"] = "no"
        servicio["healthcheck"].update(interval="2s", start_period="25s", retries=25)
        if clave == "postgres":
            servicio["healthcheck"]["test"] = [
                "CMD", "pg_isready", "-h", "127.0.0.1", "-U", "ensayo", "-d", "ensayo",
            ]
        servicio["networks"] = {"ninjasec-net": {"aliases": [HOST]} if clave == "caddy" else {}}
        esperados = {
            "postgres": {"postgres_data": "/var/lib/postgresql/data"},
            "caddy": {"caddy_data": "/data", "caddy_config": "/config"},
            "backend": {"uploads_data": "/data/uploads"},
            "frontend": {},
        }[clave]
        if len(servicio.get("volumes", [])) != len(esperados) + (clave == "caddy"):
            raise ValueError("Número de montajes inesperado")
        for volumen in servicio.get("volumes", []):
            if (volumen["type"] == "volume"
                    and esperados.pop(volumen["source"], None) == volumen["target"]):
                continue
            if (clave != "caddy" or volumen["type"] != "bind"
                    or volumen["target"] != "/etc/caddy/Caddyfile"
                    or not volumen.get("read_only")
                    or Path(volumen["source"]).resolve() != INFRA / "Caddyfile.staging"):
                raise ValueError("Montaje fuera del ensayo")
        if esperados:
            raise ValueError("Volúmenes faltantes")
    return modelo


class Laboratorio:
    def __init__(self, ruta):
        self.nombre = "ntqa-" + secrets.token_hex(10)
        self.ruta = ruta / "qa.json"
        self.cmd = [*DOCKER, "compose", "--project-name", self.nombre,
                    "--env-file", os.devnull]
        self.env = dict(
            POSTGRES_USER="ensayo", POSTGRES_DB="ensayo",
            POSTGRES_PASSWORD=secrets.token_hex(24), JWT_SECRET_KEY=secrets.token_hex(40),
            DOMAIN=HOST, CORS_ORIGINS="https://" + HOST, STAGING_HOSTNAME=HOST,
            STAGING_CORS_ORIGINS="https://" + HOST,
        )

    def seleccionar(self, imagenes):
        modelo = json.loads(ejecutar([
            *self.cmd, "-f", "docker-compose.prod.yml", "-f", "docker-compose.staging.yml",
            "config", "--format", "json",
        ], env={**self.env, **imagenes}))
        aislar(modelo, self.nombre)
        temporal = self.ruta.with_suffix(".nuevo.json")
        temporal.write_text(json.dumps(modelo), encoding="utf-8")
        final = json.loads(ejecutar([*self.cmd, "-f", str(temporal), "config", "--format", "json"]))
        for recurso in [*final["volumes"].values(), *final["networks"].values()]:
            if recurso.get("external") or not recurso["name"].startswith(self.nombre + "_"):
                raise ValueError("Recurso compartido")
        for servicio in final["services"].values():
            if servicio.get("ports") or servicio.get("container_name"):
                raise ValueError("Publicación de QA inesperada")
        temporal.replace(self.ruta)

    def compose(self, *args, entrada=b""):
        return ejecutar([*self.cmd, "-f", str(self.ruta), *args], entrada=entrada)

    def iniciar(self, *servicios):
        print("Iniciando", ", ".join(servicios) if servicios else "los cuatro servicios", flush=True)
        self.compose("up", "-d", "--no-build", "--pull", "never", "--wait",
                     "--wait-timeout", "360", *servicios)

    def exec(self, servicio, *args, entrada=b""):
        return self.compose("exec", "-T", servicio, *args, entrada=entrada)

    def auxiliar(self, *args, entrada=b"", root=False):
        return self.compose("run", "--rm", "--pull", "never", "--no-deps", "-T",
                            *(["--user", "root"] if root else []),
                            "backend", *args, entrada=entrada)

    def verificar_imagenes(self, refs):
        for servicio in ("backend", "frontend"):
            contenedor = self.compose("ps", "-q", servicio).decode().strip()
            real = ejecutar([*DOCKER, "inspect", "--format", "{{.Image}}", contenedor])
            if real.decode().strip() != identificador(refs["STAGING_" + servicio.upper() + "_IMAGE"]):
                raise ValueError("La imagen en ejecución difiere del manifiesto")


@contextmanager
def laboratorio():
    comprobar_motor()
    with tempfile.TemporaryDirectory(prefix="ntqa-") as ruta:
        lab = Laboratorio(Path(ruta))
        print("Laboratorio", lab.nombre, flush=True)
        try:
            yield lab
        finally:
            if lab.ruta.exists():
                lab.compose("down", "--volumes", "--timeout", "5")
                etiqueta = "label=com.docker.compose.project=" + lab.nombre
                for vista in (["ps", "-aq"], ["volume", "ls", "-q"], ["network", "ls", "-q"]):
                    if ejecutar([*DOCKER, *vista, "--filter", etiqueta]).strip():
                        raise RuntimeError("Quedan recursos de " + lab.nombre)
                print("Retirado", lab.nombre, flush=True)
