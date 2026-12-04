# AudioEpub TTS backend: Edge voices (Node) + VieNeu voices (Python worker pool), CPU only.
# Build from the repository root:  docker build -f docker/Dockerfile -t <user>/audioepub-tts .
FROM node:24-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONIOENCODING=utf-8 \
    HF_HOME=/data/hf

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv python3-pip libsndfile1 espeak-ng curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# Python environment (the Node middleware spawns `python`, which resolves to this venv)
RUN python3 -m venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH
# CPU-only torch first, so vieneu does not pull the multi-GB CUDA build
RUN pip install "torch==2.14.1+cpu" --extra-index-url https://download.pytorch.org/whl/cpu
RUN pip install vieneu==3.8.3 fastapi==0.145.0 "uvicorn==0.54.0" soundfile numpy

WORKDIR /app
# Node side: only msedge-tts is needed (server/ttsMiddleware.js is an ES module)
RUN echo '{"name":"audioepub-tts","private":true,"type":"module","dependencies":{"msedge-tts":"2.1.0"}}' > package.json \
 && npm install --omit=dev --no-audit --no-fund
COPY server/ttsMiddleware.js server/tts_worker.py ./server/
COPY docker/server.mjs docker/bench.py ./docker/

RUN mkdir -p /data/hf && chown -R node:node /data /app
USER node
VOLUME /data/hf

# glibc malloc returns freed memory to the OS and mmaps big blocks on every allocation; the ONNX models allocate
# large tensors per decode step, and page faults are costly in VMs (measured +35% single-thread speed in WSL2)
ENV MALLOC_MMAP_THRESHOLD_=33554432 \
    MALLOC_TRIM_THRESHOLD_=4294967295 \
    MALLOC_TOP_PAD_=268435456

ENV PORT=8080 \
    TTS_WORKERS=2 \
    VIENEU_PRELOAD=v3turbo
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=300s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT}/api/tts?health=1" >/dev/null || exit 1

CMD ["node", "docker/server.mjs"]
