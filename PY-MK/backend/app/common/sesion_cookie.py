"""La sesión del navegador viaja en una cookie que JavaScript no puede leer (ADR-011).

La cookie sola no autentica: el navegador la adjunta aunque la petición la provoque
otra web. Por eso HTTP exige además `CABECERA`, que otra web no puede poner sin pasar
por CORS, y el WebSocket, que no admite cabeceras propias, comprueba el origen.
Las integraciones siguen con `Authorization: Bearer`.
"""

from urllib.parse import urlsplit

from fastapi import Request, Response, WebSocket

from app.core.config import settings

CABECERA = "x-sesion-web"


def nombre() -> str:
    # `__Host-` obliga al navegador a exigir HTTPS y a no compartirla con subdominios.
    return "__Host-nt_sesion" if settings.is_production else "nt_sesion"


def poner(response: Response, token: str) -> None:
    response.set_cookie(
        nombre(), token, max_age=settings.access_token_expire_minutes * 60,
        path="/", httponly=True, secure=settings.is_production, samesite="strict",
    )


def quitar(response: Response) -> None:
    response.delete_cookie(nombre(), path="/", httponly=True, secure=settings.is_production, samesite="strict")


def leer(request: Request) -> str | None:
    return request.cookies.get(nombre()) or None if request.headers.get(CABECERA) == "1" else None


def leer_websocket(websocket: WebSocket) -> str | None:
    origen = websocket.headers.get("origin", "")
    propios = {websocket.headers.get("host"), websocket.headers.get("x-forwarded-host")} - {None, ""}
    if origen not in settings.cors_origin_list and urlsplit(origen).netloc not in propios:
        return None
    return websocket.cookies.get(nombre()) or None