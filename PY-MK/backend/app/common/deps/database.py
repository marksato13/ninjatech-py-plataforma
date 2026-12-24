"""La sesión de base de datos de cada petición.

Las peticiones esperan turno ANTES de pedir una conexión, y esperan en el bucle
de eventos, sin ocupar un hilo. Si esperasen dentro del grupo de conexiones
llenarían los hilos, y las que ya tienen conexión no encontrarían uno para
terminar y devolverla: el servidor entero se quedaba parado con unas 60
peticiones a la vez (auditoría del 24/12/2026).

Por eso los turnos son siempre menos que las conexiones. Las que sobran son para
lo que no pasa por aquí: tareas en segundo plano y comprobación de salud.
"""

import asyncio
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import asynccontextmanager
from weakref import WeakKeyDictionary

import anyio
from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.core.config import settings
from app.db.session import SessionLocal

OCUPADO = "El servidor está ocupado. Vuelve a intentarlo en unos segundos."

# Un semáforo pertenece a su bucle de eventos, y las pruebas abren varios.
_turnos: WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Semaphore] = WeakKeyDictionary()


def _semaforo() -> asyncio.Semaphore:
    bucle = asyncio.get_running_loop()
    if bucle not in _turnos:
        _turnos[bucle] = asyncio.Semaphore(settings.db_turnos)
    return _turnos[bucle]


@asynccontextmanager
async def turno_de_base() -> AsyncIterator[None]:
    """Reserva sitio para usar una conexión. Si no llega a tiempo, 503."""
    semaforo = _semaforo()
    try:
        await asyncio.wait_for(semaforo.acquire(), settings.db_turno_segundos)
    except TimeoutError:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, OCUPADO, headers={"Retry-After": "5"}
        ) from None
    try:
        yield
    finally:
        semaforo.release()


async def get_db() -> AsyncGenerator[Session, None]:
    async with turno_de_base():
        db = SessionLocal()
        try:
            yield db
        finally:
            # Aunque quien llamó haya cortado, la conexión se devuelve.
            with anyio.CancelScope(shield=True):
                await run_in_threadpool(db.close)
