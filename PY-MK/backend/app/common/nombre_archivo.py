import re
import unicodedata


def nombre_archivo(texto: str) -> str:
    """Texto escrito a mano, apto para el nombre de una descarga.

    La cabecera HTTP no admite cualquier carácter: un guion largo en el nombre
    del cliente bastaba para que la descarga respondiera 500.
    """
    ascii_ = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Za-z0-9.-]+", "_", ascii_).strip("_")
