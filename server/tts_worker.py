import os
import gc
import threading
import io
import time
import logging
from typing import Optional, Dict
import soundfile as sf
try:
    import torch  # optional: VieNeu runs on ONNX Runtime, so the portable Windows bundle ships without torch
except ImportError:
    torch = None
from fastapi import FastAPI, HTTPException, Response
from pydantic import BaseModel
import uvicorn

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("TTSWorker")

app = FastAPI(title="AudioEpub Local TTS Worker", version="1.0.0")

# Globals for VieNeu: engines are loaded on demand and only one is kept in memory at a time
vieneu_engine = None
vieneu_engine_mode: Optional[str] = None
vieneu_lock = threading.Lock()

# VieNeu-TTS models: "v3turbo" (48 kHz, higher quality, heavier) or "v3nano" (24 kHz, for weak CPUs).
VIENEU_MODES = ("v3turbo", "v3nano")
VIENEU_DEFAULT_MODE = os.environ.get("VIENEU_MODE", "v3nano")
if VIENEU_DEFAULT_MODE not in VIENEU_MODES:
    VIENEU_DEFAULT_MODE = "v3nano"

# mode -> {slug ("thien_minh") -> engine voice name}, filled from list_preset_voices() when a model loads
VIENEU_VOICE_MAPS: Dict[str, Dict[str, str]] = {}
VIENEU_DEFAULT_VOICES = {"v3turbo": "Thiện Minh", "v3nano": "Minh Quân"}

# Voice ids saved by the previous (nano-only) version -> closest Turbo voice
VIENEU_LEGACY_ALIASES = {
    "minh_quan": "Phạm Tuyên",
    "ai_han": "Thùy Dung",
    "huu_quan": "Minh Đức",
    "xuan_tien": "Mai Anh",
    "anh_khoi": "Thiện Minh",
    "manh_dung": "Hải Đăng",
    "phuong_trang": "Đoan Trang",
    "bao_ngoc": "Kim Thanh",
    "tuan_kiet": "Quốc Tuấn",
}
# ...and Turbo-only voices -> closest Nano voice
VIENEU_TURBO_TO_NANO = {
    "thien_minh": "Anh Khôi",
    "pham_tuyen": "Minh Quân",
    "minh_duc": "Hữu Quân",
    "hai_dang": "Mạnh Dũng",
    "thuy_dung": "Ái Hân",
    "doan_trang": "Xuân Tiên",
    "kim_thanh": "Mỹ Duyên",
    "quoc_tuan": "Minh Quân",
}


def slugify_voice(name: str) -> str:
    import re
    import unicodedata

    base = unicodedata.normalize("NFD", name.replace("đ", "d").replace("Đ", "D"))
    base = "".join(c for c in base if unicodedata.category(c) != "Mn").lower()
    return re.sub(r"[^a-z0-9]+", "_", base).strip("_")


def load_vieneu(mode: str):
    """Return the engine for `mode`, loading it on first use and unloading the other model."""
    global vieneu_engine, vieneu_engine_mode
    with vieneu_lock:
        if vieneu_engine is not None and vieneu_engine_mode == mode:
            return vieneu_engine
        if vieneu_engine is not None:
            logger.info("Unloading VieNeu %s to switch to %s", vieneu_engine_mode, mode)
            vieneu_engine = None
            vieneu_engine_mode = None
            gc.collect()
        try:
            import vieneu

            logger.info("Loading VieNeu-TTS (%s)...", mode)
            t0 = time.time()
            # VieNeu runs on ONNX Runtime, which ignores torch.set_num_threads: pass the per-worker thread budget
            # explicitly (default: ORT's own choice, half the logical cores up to 8)
            ort_threads = int(os.environ.get("TORCH_THREADS", "0") or 0)
            engine = vieneu.Vieneu(mode, threads=ort_threads) if ort_threads > 0 else vieneu.Vieneu(mode)
            VIENEU_VOICE_MAPS[mode] = {
                slugify_voice(name): name for _label, name in engine.list_preset_voices()
            }
            vieneu_engine, vieneu_engine_mode = engine, mode
            logger.info(
                "VieNeu-TTS %s ready in %.1fs: %d voices, %s Hz",
                mode,
                time.time() - t0,
                len(VIENEU_VOICE_MAPS[mode]),
                getattr(engine, "sample_rate", "?"),
            )
            return engine
        except Exception as e:
            logger.error(f"Failed to initialize VieNeu {mode}: {e}", exc_info=True)
            raise HTTPException(status_code=503, detail=f"VieNeu {mode} could not be loaded")


@app.on_event("startup")
def startup_event():
    # VieNeu is loaded on the first request unless VIENEU_PRELOAD names a mode: with several workers a cold
    # one would otherwise stall the first sentence it is handed for the whole model load.
    preload = os.environ.get("VIENEU_PRELOAD", "").strip()
    if preload in VIENEU_MODES:
        def _preload():
            try:
                load_vieneu(preload)
            except Exception as e:
                logger.error("VieNeu preload failed: %s", e)
        threading.Thread(target=_preload, name="vieneu-preload", daemon=True).start()

class TTSRequest(BaseModel):
    text: str
    engine: str = "vieneu"  # only "vieneu" is served here (Edge is handled by the Node server)
    voice: str = ""
    speed: float = 1.0
    mode: Optional[str] = None  # VieNeu model: "v3turbo" | "v3nano"

def resolve_vieneu_voice(voice: str, mode: str) -> str:
    voices = VIENEU_VOICE_MAPS.get(mode, {})
    v_clean = voice.strip()
    if v_clean.lower().startswith("vieneu:"):
        v_clean = v_clean[len("vieneu:"):]
    key = slugify_voice(v_clean)

    if key in voices:
        return voices[key]
    legacy = (VIENEU_LEGACY_ALIASES if mode == "v3turbo" else VIENEU_TURBO_TO_NANO).get(key)
    if legacy and slugify_voice(legacy) in voices:
        return legacy
    default = VIENEU_DEFAULT_VOICES.get(mode, "")
    if default in voices.values():
        return default
    return next(iter(voices.values()), default)


def synthesize_vieneu(text: str, voice: str, speed: float = 1.0, mode: Optional[str] = None) -> bytes:
    mode = mode if mode in VIENEU_MODES else VIENEU_DEFAULT_MODE
    engine = load_vieneu(mode)

    target_voice = resolve_vieneu_voice(voice, mode)
    sr = getattr(engine, "sample_rate", 24000)

    try:
        wav = engine.infer(text, voice=target_voice)
    except Exception as e:
        logger.error(f"VieNeu infer error with voice {target_voice}: {e}")
        # fallback to the default voice of this model
        wav = engine.infer(text, voice=resolve_vieneu_voice(VIENEU_DEFAULT_VOICES[mode], mode))

    buf = io.BytesIO()
    sf.write(buf, wav, sr, format='WAV')
    return buf.getvalue()

@app.get("/health")
def health():
    return {
        "status": "ready",
        "vieneu_ready": vieneu_engine is not None,
        "vieneu_loaded_mode": vieneu_engine_mode,
        "vieneu_modes": list(VIENEU_MODES),
        "vieneu_voices": list(VIENEU_VOICE_MAPS.get(vieneu_engine_mode or "", {}).values()),
    }

@app.post("/tts")
def tts_endpoint(req: TTSRequest):
    t0 = time.time()
    text = req.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Text cannot be empty")

    engine = req.engine.lower().strip()
    if engine.startswith("vieneu") or req.voice.startswith("vieneu:"):
        wav_bytes = synthesize_vieneu(text, req.voice, req.speed, req.mode)
    else:
        # Kokoro was removed; anything else is not served by this worker
        raise HTTPException(status_code=400, detail=f"Unsupported TTS engine: {req.engine}")

    duration = time.time() - t0
    logger.info(f"Synthesized ({req.engine}{'/' + req.mode if req.mode else ''}/{req.voice}) in {duration:.2f}s, {len(wav_bytes)} bytes")
    return Response(content=wav_bytes, media_type="audio/wav")

if __name__ == "__main__":
    # Several workers run side by side (see server/ttsMiddleware.js): each gets its own port and a share of the CPU
    threads = int(os.environ.get("TORCH_THREADS", "0") or 0)
    if threads > 0 and torch is not None:
        torch.set_num_threads(threads)
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("PORT", "5055")), log_level="info")
