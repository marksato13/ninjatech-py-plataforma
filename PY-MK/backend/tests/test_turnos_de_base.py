"""El servidor no se bloquea con muchas peticiones a la vez (FUN-01).

La versión anterior esperaba la conexión dentro de un hilo: con más peticiones que
hilos, las que tenían conexión no encontraban uno para terminar y nadie avanzaba.
"""

import asyncio
import time

import httpx
import pytest
from fastapi import Depends, FastAPI, HTTPException
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, sessionmaker

from app.common.deps import database
from app.core.config import Settings, settings
from app.main import app


@pytest.fixture
def pocas_conexiones(tmp_path, monkeypatch):
    """Cinco conexiones y cuatro turnos: el límite se alcanza con pocas peticiones."""
    motor = create_engine(f"sqlite:///{tmp_path / 'turnos.db'}", pool_size=5, max_overflow=0, pool_timeout=2)
    monkeypatch.setattr(database, "SessionLocal", sessionmaker(bind=motor))
    monkeypatch.setattr(settings, "db_pool_size", 5)
    monkeypatch.setattr(settings, "db_max_overflow", 0)
    monkeypatch.setattr(settings, "db_reserva", 1)
    yield motor
    motor.dispose()


def _api() -> FastAPI:
    api = FastAPI()

    def primera_consulta(db: Session = Depends(database.get_db)) -> Session:
        db.execute(text("SELECT 1"))  # toma la conexión en un hilo y lo suelta
        return db

    @api.get("/")
    def leer(db: Session = Depends(primera_consulta)) -> int:
        time.sleep(0.01)
        return db.execute(text("SELECT 1")).scalar_one()

    return api


def _a_la_vez(api: FastAPI, cuantas: int) -> list[httpx.Response]:
    async def correr():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=api), base_url="http://t") as c:
            return await asyncio.gather(*(c.get("/") for _ in range(cuantas)))

    return asyncio.run(correr())


def test_150_peticiones_a_la_vez_responden_todas(pocas_conexiones):
    respuestas = _a_la_vez(_api(), 150)
    assert [r.status_code for r in respuestas] == [200] * 150
    assert pocas_conexiones.pool.checkedout() == 0


def test_sin_turno_responde_503_y_no_retiene_nada(pocas_conexiones, monkeypatch):
    monkeypatch.setattr(settings, "db_turno_segundos", 0.05)

    async def correr():
        async with database.turno_de_base(), database.turno_de_base(), database.turno_de_base():
            async with database.turno_de_base():
                with pytest.raises(HTTPException) as error:
                    async with database.turno_de_base():
                        pass
        # Al soltarlos vuelve a haber sitio para los cuatro.
        async with database.turno_de_base():
            pass
        return error.value

    error = asyncio.run(correr())
    assert error.status_code == 503
    assert error.detail == database.OCUPADO
    assert error.headers == {"Retry-After": "5"}


def test_un_error_devuelve_el_turno_y_la_conexion(pocas_conexiones):
    api = _api()

    @api.get("/falla")
    def falla(db: Session = Depends(database.get_db)):
        db.execute(text("SELECT 1"))
        raise HTTPException(409, "no")

    async def correr():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=api), base_url="http://t") as c:
            return [(await c.get("/falla")).status_code for _ in range(12)]

    assert asyncio.run(correr()) == [409] * 12
    assert pocas_conexiones.pool.checkedout() == 0


def test_los_turnos_son_menos_que_las_conexiones():
    s = Settings(_env_file=None)
    assert 0 < s.db_turnos < s.db_pool_size + s.db_max_overflow
    with pytest.raises(ValueError, match="DB_RESERVA"):
        Settings(_env_file=None, db_pool_size=2, db_max_overflow=0, db_reserva=2)


def test_salud_distingue_proceso_vivo_de_base_disponible(monkeypatch, tmp_path):
    async def pedir(ruta):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c:
            return await c.get(ruta)

    assert asyncio.run(pedir("/health/ready")).json() == {"status": "ok"}
    roto = create_engine(f"sqlite:///{tmp_path / 'no-existe' / 'x.db'}")
    monkeypatch.setattr("app.main.engine", roto)
    respuesta = asyncio.run(pedir("/health/ready"))
    assert respuesta.status_code == 503
    assert "no-existe" not in respuesta.text
    assert asyncio.run(pedir("/health")).status_code == 200
