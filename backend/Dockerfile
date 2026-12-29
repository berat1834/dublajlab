# Docker's official python image, pulled from its AWS ECR Public mirror so a
# Docker Hub outage or pull rate limit does not break the Railway build.
FROM public.ecr.aws/docker/library/python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    DEBIAN_FRONTEND=noninteractive \
    APP_ENV=production \
    MEDIA_ROOT=/app/media

RUN apt-get update \
    && apt-get install --yes --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY backend/requirements.txt /app/backend/requirements.txt
RUN python -m pip install --requirement /app/backend/requirements.txt

COPY backend /app/backend
# Ready-made scenes: the browser does not have to send them back for a dub.
COPY frontend/public/templates/*.mp4 /app/scene-videos/

# The app runs as this user, not as root. The entrypoint starts as root only to hand
# the mounted volume over (Railway mounts it owned by root) and then drops the rights.
RUN useradd --system --uid 10001 --user-group --create-home --home-dir /home/dublajlab dublajlab \
    && mkdir -p /app/media \
    && chown dublajlab:dublajlab /app/media \
    && sed -i 's/\r$//' /app/backend/docker-entrypoint.sh

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:' + os.getenv('PORT', '8000') + '/api/health', timeout=3)"

ENTRYPOINT ["sh", "/app/backend/docker-entrypoint.sh"]

# Job registry process belleğinde olduğu için bu sprintte tek Uvicorn worker kullanılır.
CMD ["sh", "-c", "python -m alembic -c backend/alembic.ini upgrade head && exec uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1 --proxy-headers --forwarded-allow-ips='*'"]
