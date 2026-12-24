FROM python:3.12-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

COPY requirements.txt .
RUN pip install --no-cache-dir --upgrade pip && pip install --no-cache-dir -r requirements.txt

RUN groupadd --system app && useradd --system --gid app --create-home app
RUN install -d -m 0750 -o app -g app /data/uploads

COPY --chown=app:app app ./app
COPY --chown=app:app alembic.ini ./alembic.ini

USER app

EXPOSE 8024

# Caddy reutiliza las conexiones en reposo hasta 2 minutos y uvicorn las cerraba a los 5
# segundos: la petición que llegaba justo entonces fallaba. Aquí espera más que el proxy.
CMD ["sh", "-c", "python -m app.db.migrate && exec python -m uvicorn app.main:app --host 0.0.0.0 --port 8024 --timeout-keep-alive 150"]
