# syntax=docker/dockerfile:1
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    TORCH_HOME=/opt/torch \
    AVATAR_DATA_DIR=/app/state \
    OMP_NUM_THREADS=2 \
    MKL_NUM_THREADS=2 \
    ENABLE_F5=0
WORKDIR /app

COPY requirements-demo.txt ./
RUN python -m pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.15.0 \
    && python -m pip install --no-cache-dir -r requirements-demo.txt

COPY accounts.py emotion_api.py text_generation.py emotion_calibration.json ./
COPY tts/ ./tts/
COPY research/ ./research/
COPY web/ ./web/
COPY data/prepared/manifest.json ./data/prepared/manifest.json

RUN python -c "from tts.silero_provider import _get_model; _get_model()"
ARG MODEL_ARCHIVE_URL
RUN --mount=type=bind,source=.,target=/source \
    python /source/scripts/docker_weights.py /source /app/artifacts/models

RUN useradd --uid 10001 --create-home avatar \
    && mkdir -p /app/cache/tts /app/state/private \
    && chown -R avatar:avatar /app/state /app/cache \
    && chmod 700 /app/state/private \
    && chmod -R a+rX /app/artifacts /opt/torch
USER avatar
EXPOSE 8000

HEALTHCHECK --interval=20s --timeout=5s --start-period=45s \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4).close()"

CMD ["python", "-m", "uvicorn", "emotion_api:app", "--host", "0.0.0.0", "--port", "8000"]
