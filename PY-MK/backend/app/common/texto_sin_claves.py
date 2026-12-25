"""Rechaza textos que llevan una clave en vez de decir dónde está guardada."""

import re

# Formas de secreto conocidas. No pretende ser exhaustivo: evita el error
# común de pegar la clave en vez de decir dónde está.
_SECRETO = re.compile(
    r"(sk-[A-Za-z0-9_-]{8,}|sk_(live|test)_[A-Za-z0-9]{8,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}"
    r"|-----BEGIN [A-Z ]*(PRIVATE KEY|CERTIFICATE)|AKIA[0-9A-Z]{12,}|xox[abprs]-[A-Za-z0-9-]{8,}"
    r"|AIza[0-9A-Za-z_-]{20,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"
    r"|(password|passwd|contrase[nñ]a|clave|token|secret)\s*[:=]\s*\S+)",
    re.IGNORECASE,
)


def sin_secretos(valor: str | None) -> str | None:
    if valor is None:
        return None
    valor = valor.strip()
    if _SECRETO.search(valor):
        raise ValueError("Escribe dónde está la clave (p. ej. 'gestor de la empresa, entrada X'), nunca la clave.")
    return valor or None
