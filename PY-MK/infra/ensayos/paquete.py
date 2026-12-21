"""Verificación en memoria de un volcado PostgreSQL y un TAR de archivos.

La huella del manifiesto debe proceder de una referencia de confianza externa al
paquete. El inventario es JSON opaco para este módulo. Su significado lo valida
quien lo genera. No se ejecuta SQL ni se extraen archivos al sistema de archivos.
"""

from collections.abc import Mapping
from dataclasses import dataclass
import gzip
from hashlib import sha256
from io import BytesIO
import json
import re
import tarfile
import zlib


Esperados = Mapping[str, bytes | str]


def _json(valor) -> bytes:
    return json.dumps(valor, sort_keys=True, allow_nan=False, separators=(",", ":")).encode()


def _ruta(ruta: str) -> None:
    if (not isinstance(ruta, str) or not ruta.isprintable() or "\\" in ruta or ":" in ruta
            or any(parte in ("", ".", "..") for parte in ruta.split("/"))):
        raise ValueError("Ruta relativa inválida")


def _huellas(esperados: Esperados) -> dict[str, str]:
    """Acepta bytes originales o una huella SHA-256 hexadecimal por archivo."""
    resultado = {}
    for ruta, valor in esperados.items():
        _ruta(ruta)
        if isinstance(valor, bytes):
            resultado[ruta] = sha256(valor).hexdigest()
        elif isinstance(valor, str) and re.fullmatch(r"[A-Fa-f0-9]{64}", valor):
            resultado[ruta] = valor.lower()
        else:
            raise ValueError("Se requieren bytes o SHA-256 hexadecimal")
        partes = ruta.split("/")
        if any("/".join(partes[:i]) in esperados for i in range(1, len(partes))):
            raise ValueError("Una ruta de archivo coincide con un directorio")
    return resultado


def _contenido(tar: bytes, esperados: Esperados) -> dict[str, bytes]:
    huellas = _huellas(esperados)
    archivos = {}
    vistos = set()
    try:
        with tarfile.open(fileobj=BytesIO(tar), mode="r:") as copia:
            for item in copia:
                ruta = item.name.removeprefix("./")
                if item.isdir() and item.name == ".":
                    ruta = "."
                else:
                    _ruta(ruta)
                if ruta in vistos:
                    raise ValueError("Entrada TAR duplicada")
                vistos.add(ruta)
                if item.isdir():
                    if item.size or (ruta != "." and not any(k.startswith(ruta + "/") for k in huellas)):
                        raise ValueError("Directorio TAR inesperado")
                    continue
                if (item.type not in (tarfile.REGTYPE, tarfile.AREGTYPE)
                        or item.sparse is not None or ruta not in huellas):
                    raise ValueError("Entrada TAR inesperada o no regular")
                original = esperados[ruta]
                if isinstance(original, bytes) and item.size != len(original):
                    raise ValueError("Tamaño de archivo incorrecto")
                contenido = copia.extractfile(item).read()
                if len(contenido) != item.size or sha256(contenido).hexdigest() != huellas[ruta]:
                    raise ValueError("El contenido no coincide con la huella esperada")
                archivos[ruta] = contenido
            # tarfile también acepta un archivo sin los dos bloques de cierre.
            resto = tar[copia.offset:]
            if len(resto) < 1024 or len(resto) % 512 or any(resto):
                raise ValueError("Cierre TAR inválido")
    except tarfile.TarError as exc:
        raise ValueError("TAR incompleto o inválido") from exc
    if archivos.keys() != huellas.keys():
        raise ValueError("Faltan archivos esperados")
    return archivos


def empaquetar(archivos: Mapping[str, bytes]) -> bytes:
    """Reconstruye solo archivos regulares con permisos privados."""
    _huellas(archivos)
    datos = BytesIO()
    with tarfile.open(fileobj=datos, mode="w") as copia:
        for ruta, contenido in sorted(archivos.items()):
            if not isinstance(contenido, bytes):
                raise ValueError("Se necesitan los bytes de cada archivo")
            item = tarfile.TarInfo(ruta)
            item.size = len(contenido)
            item.mode = 0o600
            copia.addfile(item, BytesIO(contenido))
    return datos.getvalue()


def _validar_sql(sql: bytes) -> None:
    texto = sql.replace(b"\r\n", b"\n")
    inicio = b"--\n-- PostgreSQL database dump\n--\n"
    cierre = rb"(?m)^-- PostgreSQL database dump complete\n--\s*(?:\\unrestrict ([A-Za-z0-9]+)\s*)?\Z"
    final = re.search(cierre, texto)
    if not texto.startswith(inicio) or not final or not texto[len(inicio):final.start()].strip():
        raise ValueError("Volcado PostgreSQL incompleto")
    marcas = re.findall(rb"(?m)^\\restrict ([A-Za-z0-9]+)[ \t]*$", texto)
    if marcas != ([final[1]] if final[1] else []):
        raise ValueError("Marcas del volcado inconsistentes")


def _descomprimir(datos: bytes) -> bytes:
    lector = zlib.decompressobj(wbits=16 + zlib.MAX_WBITS)
    try:
        sql = lector.decompress(datos)
    except zlib.error as exc:
        raise ValueError("Gzip inválido") from exc
    if not lector.eof or lector.unused_data:
        raise ValueError("Gzip truncado o con datos adicionales")
    _validar_sql(sql)
    return sql


@dataclass(frozen=True)
class Paquete:
    sql_gz: bytes
    uploads: bytes
    manifiesto: bytes

    @classmethod
    def crear(cls, sql: bytes, tar: bytes, filas: list[dict], esquema: str, *, esperados: Esperados):
        if not re.fullmatch(r"[A-Za-z0-9_-]+", esquema):
            raise ValueError("Esquema inválido")
        _validar_sql(sql)
        _contenido(tar, esperados)
        comprimido = gzip.compress(sql, mtime=0)
        manifiesto = {
            "esquema": esquema,
            "inventario": filas,
            "sql_gz": sha256(comprimido).hexdigest(),
            "uploads": sha256(tar).hexdigest(),
            "archivos": _huellas(esperados),
        }
        return cls(comprimido, tar, _json(manifiesto))

    def abrir(self, huella: str, esquema: str, *, esperados: Esperados) -> tuple[bytes, bytes]:
        """Verifica el conjunto antes de devolver el SQL plano y un TAR reconstruido."""
        if sha256(self.manifiesto).hexdigest() != huella:
            raise ValueError("Manifiesto modificado")
        datos = json.loads(self.manifiesto)
        if datos["esquema"] != esquema:
            raise ValueError("Esquema incompatible")
        if (sha256(self.sql_gz).hexdigest() != datos["sql_gz"]
                or sha256(self.uploads).hexdigest() != datos["uploads"]):
            raise ValueError("El paquete no coincide con el manifiesto")
        if datos["archivos"] != _huellas(esperados):
            raise ValueError("El manifiesto no coincide con los archivos esperados")
        archivos = _contenido(self.uploads, esperados)
        return _descomprimir(self.sql_gz), empaquetar(archivos)


def comparar(paquete: Paquete, filas: list[dict], tar: bytes, *, esperados: Esperados) -> None:
    """Compara los datos restaurados con el manifiesto ya verificado al abrir."""
    datos = json.loads(paquete.manifiesto)
    if _json(filas) != _json(datos["inventario"]):
        raise ValueError("Cambió el inventario")
    if datos["archivos"] != _huellas(esperados):
        raise ValueError("Cambiaron las huellas esperadas")
    _contenido(tar, esperados)
