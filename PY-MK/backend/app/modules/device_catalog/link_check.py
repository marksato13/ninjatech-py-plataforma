"""29-P5: comprobar los enlaces oficiales del catálogo sin borrarlos nunca.

Tres resultados posibles por enlace:

    ok        responde. Se quita la marca de caído si la tenía.
    caido     404, 410, 5xx, sin DNS o sin conexión. Se marca `broken_since`
              (sin perder la fecha original) y, si no había respaldo, se
              sugiere la copia del archivo web.
    dudoso    401, 403 o 429: el fabricante bloquea robots. No prueba nada,
              así que no se cambia la marca; solo se anota la comprobación.

Se sale a internet, así que hay una guarda contra SSRF: solo http(s), y cada
salto (también las redirecciones) debe resolver a direcciones públicas. Un
enlace a `localhost` o a la red interna nunca se visita.

Importarlo no abre conexiones. El barrido periódico es un proceso aparte que
exige `--enable`, igual que el de alertas (`app/modules/alerts/daily.py`).
"""

from __future__ import annotations

import argparse
import asyncio
import ipaddress
import logging
import signal
import socket
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from typing import Literal
from urllib.parse import urljoin, urlsplit

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.time_utils import utcnow
from app.db.models.catalog_device_link import CatalogDeviceLink
from app.db.session import SessionLocal

logger = logging.getLogger(__name__)

Resultado = Literal["ok", "caido", "dudoso"]
Resolver = Callable[[str], Iterable[str]]

ARCHIVO_WEB = "https://web.archive.org/web/"
_SALTOS = 5
_TIMEOUT = httpx.Timeout(10.0)
_DUDOSOS = {401, 403, 429}
_CABECERAS = {"User-Agent": "NinjaTech-Catalogo/1.0 (verificador de enlaces)"}


def _resolver(host: str) -> list[str]:
    return [info[4][0] for info in socket.getaddrinfo(host, None)]


def destino_publico(url: str, resolver: Resolver | None = None) -> bool:
    """Solo http(s) y solo hosts que resuelven a direcciones públicas."""
    resolver = resolver or _resolver
    partes = urlsplit(url)
    if partes.scheme not in ("http", "https") or not partes.hostname:
        return False
    try:
        direcciones = list(resolver(partes.hostname))
    except OSError:
        return False
    return bool(direcciones) and all(ipaddress.ip_address(d.split("%")[0]).is_global for d in direcciones)


def archivo_sugerido(url: str) -> str:
    """La copia más reciente en Wayback Machine. Se construye, no se consulta."""
    return ARCHIVO_WEB + url


def comprobar(url: str, client: httpx.Client, resolver: Resolver | None = None) -> Resultado:
    actual = url
    for _ in range(_SALTOS + 1):
        if not destino_publico(actual, resolver):
            # Un destino privado no se visita. Para la ficha es un enlace roto.
            return "caido"
        try:
            r = client.head(actual, headers=_CABECERAS)
            if r.status_code in (405, 501):
                # Hay servidores que no aceptan HEAD: se pide la cabecera con GET.
                with client.stream("GET", actual, headers=_CABECERAS) as r:
                    pass
        except httpx.HTTPError:
            return "caido"
        if r.is_redirect and r.headers.get("location"):
            actual = urljoin(actual, r.headers["location"])
            continue
        if r.status_code in _DUDOSOS:
            return "dudoso"
        return "ok" if r.status_code < 400 else "caido"
    return "caido"  # demasiadas redirecciones


def aplicar(link: CatalogDeviceLink, resultado: Resultado) -> None:
    ahora = utcnow()
    link.last_checked_at = ahora
    if resultado == "ok":
        link.broken_since = None
    elif resultado == "caido":
        link.broken_since = link.broken_since or ahora
        if not link.archive_url:
            link.archive_url = archivo_sugerido(link.url)


def nuevo_cliente() -> httpx.Client:
    # Las redirecciones se siguen a mano para validar cada salto.
    return httpx.Client(timeout=_TIMEOUT, follow_redirects=False)


def verificar_enlace(db: Session, link: CatalogDeviceLink, client: httpx.Client,
                     resolver: Resolver | None = None) -> Resultado:
    resultado = comprobar(link.url, client, resolver)
    aplicar(link, resultado)
    db.add(link)
    db.commit()
    db.refresh(link)
    return resultado


@dataclass
class Resumen:
    ok: int = 0
    caido: int = 0
    dudoso: int = 0


def verificar_todos(*, session_factory=SessionLocal, client_factory=nuevo_cliente,
                    resolver: Resolver | None = None) -> Resumen:
    """Recorre todos los enlaces, empezando por los que llevan más tiempo sin comprobar."""
    resumen = Resumen()
    with session_factory() as db, client_factory() as client:
        ids = db.scalars(
            select(CatalogDeviceLink.id).order_by(
                CatalogDeviceLink.last_checked_at.is_not(None), CatalogDeviceLink.last_checked_at, CatalogDeviceLink.id
            )
        ).all()
        for link_id in ids:
            link = db.get(CatalogDeviceLink, link_id)
            if link is None:
                continue
            resultado = verificar_enlace(db, link, client, resolver)
            setattr(resumen, resultado, getattr(resumen, resultado) + 1)
    return resumen


def _barrido() -> None:
    r = verificar_todos()
    # Solo recuentos: nunca URLs ni respuestas en el registro.
    logger.info("Enlaces del catálogo: %s bien, %s caídos, %s sin confirmar.", r.ok, r.caido, r.dudoso)


async def _servir(hora: int) -> None:
    from app.modules.alerts.services.schedule import run_daily

    loop = asyncio.get_running_loop()
    stop = asyncio.Event()
    anteriores = {}
    try:
        for sig in (signal.SIGTERM, signal.SIGINT):
            anteriores[sig] = signal.signal(sig, lambda *_: loop.call_soon_threadsafe(stop.set))
        await run_daily(_barrido, stop, hora)
    finally:
        for sig, handler in anteriores.items():
            signal.signal(sig, handler)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Comprueba los enlaces oficiales del catálogo de equipos")
    parser.add_argument("--enable", action="store_true", required=True,
                        help="Autoriza las peticiones salientes a los sitios de los fabricantes")
    parser.add_argument("--once", action="store_true", help="Una pasada y termina (para cron o systemd)")
    parser.add_argument("--hour", type=int, choices=range(24), default=3, help="Hora de Lima del barrido diario")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO)
    if args.once:
        _barrido()
    else:
        asyncio.run(_servir(args.hour))


if __name__ == "__main__":
    main()
