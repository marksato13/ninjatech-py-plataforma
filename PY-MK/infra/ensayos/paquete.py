"""Paquete efímero de la muestra P0. Solo acepta el inventario sintético."""
from dataclasses import dataclass
import gzip
from hashlib import sha256
from io import BytesIO
import json
import re
import tarfile

from . import adjuntos


def _contenido(tar: bytes) -> dict[str, bytes]:
    archivos = {}
    with tarfile.open(fileobj=BytesIO(tar), mode="r:") as copia:
        for item in copia:
            ruta = item.name.removeprefix("./")
            if item.isdir() and (ruta in ("", ".") or
                                 any(k.startswith(ruta + "/") for k in adjuntos.ARCHIVOS)):
                continue
            if (not item.isreg() or ruta not in adjuntos.ARCHIVOS or ruta in archivos
                    or item.size != len(adjuntos.ARCHIVOS[ruta])):
                raise ValueError("Entrada de adjuntos inesperada")
            archivos[ruta] = copia.extractfile(item).read()
        resto = tar[copia.offset:]
        if len(resto) < 1024 or len(resto) % 512 or any(resto):
            raise ValueError("Cierre de tar inválido")
    return archivos


def empaquetar(archivos: dict[str, bytes]) -> bytes:
    """Reconstruye el tar sin enlaces, propietarios ni rutas del archivo de entrada."""
    datos = BytesIO()
    with tarfile.open(fileobj=datos, mode="w") as copia:
        for ruta, contenido in archivos.items():
            if ruta not in adjuntos.ARCHIVOS:
                raise ValueError("Ruta ajena al ensayo")
            item = tarfile.TarInfo(ruta)
            item.size = len(contenido)
            item.mode = 0o600
            copia.addfile(item, BytesIO(contenido))
    return datos.getvalue()


@dataclass(frozen=True)
class Paquete:
    sql_gz: bytes
    uploads: bytes
    manifiesto: bytes

    @classmethod
    def crear(cls, sql: bytes, tar: bytes, filas: list[dict], esquema: str):
        if not re.fullmatch(r"[A-Za-z0-9_-]+", esquema):
            raise ValueError("Esquema inválido")
        inicio = b"-- PostgreSQL database dump"
        final = rb"(?m)^-- PostgreSQL database dump complete\n--\s*(?:\\unrestrict [A-Za-z0-9]+\s*)?\Z"
        if inicio not in sql[:512].splitlines() or not re.search(final, sql):
            raise ValueError("Volcado SQL incompleto")
        archivos = _contenido(tar)
        adjuntos.validar(filas, archivos)
        comprimido = gzip.compress(sql, mtime=0)
        manifiesto = {
            "esquema": esquema,
            "inventario": filas,
            "sql_gz": sha256(comprimido).hexdigest(),
            "uploads": sha256(tar).hexdigest(),
            "archivos": {k: sha256(v).hexdigest() for k, v in archivos.items()},
        }
        return cls(comprimido, tar, json.dumps(manifiesto, sort_keys=True).encode())

    def abrir(self, huella: str, esquema: str) -> tuple[bytes, bytes]:
        if sha256(self.manifiesto).hexdigest() != huella:
            raise ValueError("Manifiesto modificado")
        datos = json.loads(self.manifiesto)
        if datos["esquema"] != esquema:
            raise ValueError("Esquema incompatible")
        if (sha256(self.sql_gz).hexdigest() != datos["sql_gz"]
                or sha256(self.uploads).hexdigest() != datos["uploads"]):
            raise ValueError("El paquete no coincide con el manifiesto")
        archivos = _contenido(self.uploads)
        adjuntos.validar(datos["inventario"], archivos)
        if {k: sha256(v).hexdigest() for k, v in archivos.items()} != datos["archivos"]:
            raise ValueError("El contenido de los adjuntos cambió")
        return gzip.decompress(self.sql_gz), empaquetar(archivos)


def comparar(paquete: Paquete, filas: list[dict], tar: bytes):
    datos = json.loads(paquete.manifiesto)
    archivos = _contenido(tar)
    adjuntos.validar(filas, archivos)
    if filas != datos["inventario"]:
        raise ValueError("Cambió la relación entre documentos y versiones")
    if {k: sha256(v).hexdigest() for k, v in archivos.items()} != datos["archivos"]:
        raise ValueError("Cambió el contenido de los adjuntos")
