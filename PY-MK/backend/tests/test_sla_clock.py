"""35-P-07 · Calendario hábil de Lima, con entrada y salida en UTC sin zona."""

from datetime import UTC, date, datetime

import pytest

from app.modules.client_systems.sla_clock import response_due


@pytest.mark.parametrize(("opened", "hours", "expected"), [
    ("2026-12-21T13:59:59", 1, "2026-12-21T15:00:00"),
    ("2026-12-21T14:00:00", 8, "2026-12-21T22:00:00"),
    ("2026-12-21T21:00:00", 1, "2026-12-21T22:00:00"),
    ("2026-12-21T22:00:00", 1, "2026-12-22T15:00:00"),
    ("2026-12-21T23:30:00", 2, "2026-12-22T16:00:00"),
    ("2026-12-18T21:30:12.123456", 2, "2026-12-21T15:30:12.123456"),
    ("2026-12-26T02:00:00", 1, "2026-12-28T15:00:00"),
    ("2026-12-26T05:00:00", 1, "2026-12-28T15:00:00"),
    ("2026-12-27T15:00:00", 16, "2026-12-29T22:00:00"),
    ("2026-01-05T14:00:00", 744, "2026-05-13T22:00:00"),
])
def test_plazo_habil(opened, hours, expected):
    assert response_due(datetime.fromisoformat(opened), hours, set()) == datetime.fromisoformat(expected)


def test_exclusiones_del_mes_siguiente_y_fin_de_semana_no_consumen_horas():
    holidays = {date(2027, 1, 1), date(2027, 1, 2), date(2027, 1, 4)}
    assert response_due(datetime(2026, 12, 31, 21, 30), 2, holidays) == datetime(2027, 1, 5, 15, 30)
    assert response_due(datetime(2027, 1, 1, 17), 8, holidays) == datetime(2027, 1, 5, 22)


@pytest.mark.parametrize("hours", [0, -1, 745, 1.5, True, None])
def test_rechaza_plazos_invalidos(hours):
    with pytest.raises(ValueError, match="horas enteras"):
        response_due(datetime(2026, 12, 21, 14), hours, set())


def test_entrada_requiere_utc_sin_zona():
    with pytest.raises(ValueError, match="UTC sin zona"):
        response_due(datetime(2026, 12, 21, 14, tzinfo=UTC), 1, set())
