FROM python:3.12-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq-dev gcc && \
    rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt

COPY backend/app /app/app
COPY backend/tests /app/tests

ENV PYTHONPATH=/app
ENV DESTILA_DATA_DIR=/app/data
ENV DESTILA_WORKERS=4

EXPOSE 8000

CMD ["sh", "-c", "python -u -m app.bootstrap && exec gunicorn app.main:app -k uvicorn.workers.UvicornWorker --workers ${DESTILA_WORKERS:-4} --bind 0.0.0.0:8000 --timeout 120 --graceful-timeout 30"]
