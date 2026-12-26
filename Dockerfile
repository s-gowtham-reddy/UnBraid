FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HF_HOME=/data/hf \
    UNBRAID_WORK_ROOT=/tmp/unbraid \
    UNBRAID_ALLOWED_HOSTS=localhost,127.0.0.1 \
    PORT=8000

WORKDIR /app

# Create a non-root user and writable cache/temp directories.
RUN useradd --create-home --shell /bin/sh unbraid \
    && mkdir -p /data/hf /tmp/unbraid \
    && chown -R unbraid:unbraid /app /data /tmp/unbraid

COPY backend/requirements.txt ./backend/requirements.txt

# Install CPU-only PyTorch first to keep the container image small.
RUN pip install --no-cache-dir --disable-pip-version-check \
        torch --index-url https://download.pytorch.org/whl/cpu \
    && pip install --no-cache-dir --disable-pip-version-check \
        -r backend/requirements.txt

COPY --chown=unbraid:unbraid backend ./backend
COPY --chown=unbraid:unbraid frontend/dist ./frontend/dist
COPY --chown=unbraid:unbraid THIRD_PARTY_LICENSES.txt ./THIRD_PARTY_LICENSES.txt

USER unbraid
WORKDIR /app/backend

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import os, urllib.request; port = os.environ.get('PORT', '8000'); urllib.request.urlopen(f'http://127.0.0.1:{port}/api/health', timeout=3)"

CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
