"""Primera respuesta del acuerdo de mantenimiento (35-P-07)."""

from datetime import date, datetime, time, timedelta


_LIMA_OFFSET = timedelta(hours=-5)
_OPEN = time(9)
_CLOSE = time(17)


def response_due(opened_at: datetime, hours: int, holidays: set[date]) -> datetime:
    """Vencimiento en UTC sin zona. Los días excluidos se expresan en Lima."""
    if opened_at.tzinfo is not None:
        raise ValueError("La apertura debe expresarse en UTC sin zona horaria")
    if type(hours) is not int or not 1 <= hours <= 744:
        raise ValueError("El plazo debe ser de 1 a 744 horas enteras")

    local = opened_at + _LIMA_OFFSET
    remaining = timedelta(hours=hours)
    day = local.date()
    while True:
        if day.weekday() < 5 and day not in holidays:
            start = max(local, datetime.combine(day, _OPEN))
            end = datetime.combine(day, _CLOSE)
            if start < end:
                # Un plazo que agota la jornada vence exactamente a las 17 h.
                if remaining <= end - start:
                    return start + remaining - _LIMA_OFFSET
                remaining -= end - start
        day += timedelta(days=1)
