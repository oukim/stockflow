FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app

# Dépendances de production uniquement (tests : requirements-dev.txt, hors image)
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
RUN mkdir -p /app/media

EXPOSE 8000
# Adresses dont l'en-tête X-Forwarded-For est cru (le proxy). Défaut : aucune, sauf la machine elle-même.
# En production, docker-compose.prod.yml la limite au réseau Docker interne (Caddy).
ENV FORWARDED_ALLOW_IPS=127.0.0.1
# Applique les migrations puis démarre l'API (exec : uvicorn reçoit directement les signaux d'arrêt)
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --proxy-headers --forwarded-allow-ips \"$FORWARDED_ALLOW_IPS\""]
