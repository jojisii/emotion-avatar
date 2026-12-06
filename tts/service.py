import hashlib
import json
import os
import threading
from pathlib import Path
from time import monotonic

from .edge_provider import resolve_voice, synthesize_edge_sync
from .f5_provider import synthesize_f5
from .silero_provider import synthesize_silero
from .styles import EMOTIONS, ENGINES, EDGE_VOICES, is_valid_voice
from .types import TTSResult

ROOT = Path(__file__).resolve().parents[1]
CACHE_DIR = Path(os.getenv("AVATAR_CACHE_DIR") or ROOT / "cache") / "tts"
REFS_FILE = Path(os.getenv("F5_REFS_FILE") or ROOT / "refs" / "refs.json")
CKPT_FILE = ROOT / "models" / "f5_russian" / "model_last_inference.safetensors"
_cache_locks = {}
_cache_locks_guard = threading.Lock()
_edge_state_lock = threading.Lock()
_edge_retry_after = {}
EDGE_RETRY_PAUSE = 30

F5_CACHE_VERSION = "4"  # 4: добавлено выравнивание громкости

# какой голос Silero ставить вместо недоступного голоса Edge (по полу)
FALLBACK_VOICES = {"female": "baya", "emma": "xenia", "male": "aidar", "andrew": "eugene", "brian": "aidar"}


def cache_key(text, emotion, engine, voice, nfe_step):
    parts = ["unified-prosody-v1", engine, voice, emotion, text]
    if engine == "f5":
        parts.append(str(nfe_step))
        # при изменении пайплайна синтеза или референсов кэш должен инвалидироваться
        parts.append(F5_CACHE_VERSION)
        parts.append(str(REFS_FILE.stat().st_mtime_ns if REFS_FILE.exists() else 0))
        parts.append(str(CKPT_FILE.stat().st_mtime_ns if CKPT_FILE.exists() else 0))
    return hashlib.sha1("|".join(parts).encode("utf-8")).hexdigest()[:20]


def _synthesize(
    text,
    emotion="no_emotion",
    engine="edge",
    voice="female",
    nfe_step=32,
    use_cache=True,
    force=False,
    allow_fallback=True,
):
    if emotion not in EMOTIONS:
        emotion = "no_emotion"
    if engine not in ENGINES:
        raise ValueError("Движок должен быть одним из: " + ", ".join(ENGINES))
    if not is_valid_voice(engine, voice):
        raise ValueError(f"Голос '{voice}' недоступен для движка '{engine}'")

    key = cache_key(text, emotion, engine, voice, nfe_step)
    extension = ".mp3" if engine == "edge" else ".wav"  # Edge отдаёт mp3, остальные wav
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    audio_path = CACHE_DIR / (key + extension)
    meta_path = CACHE_DIR / (key + ".json")

    if use_cache and not force and audio_path.exists() and meta_path.exists():
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        meta["cached"] = True
        return TTSResult(**meta)

    if engine == "edge":
        edge_voice = resolve_voice(voice)
        with _edge_state_lock:
            recently_failed = _edge_retry_after.get(edge_voice, 0) > monotonic()
        try:
            if recently_failed and allow_fallback and not force:
                raise RuntimeError("Edge TTS недавно не ответил для этого голоса.")
            result = synthesize_edge_sync(text, emotion, voice, audio_path)
            with _edge_state_lock:
                _edge_retry_after.pop(edge_voice, None)
        except RuntimeError as error:
            if not recently_failed or force or not allow_fallback:
                with _edge_state_lock:
                    _edge_retry_after[edge_voice] = monotonic() + EDGE_RETRY_PAUSE
            if not allow_fallback:
                raise
            # Edge — облачный сервис и иногда не отдаёт звук. Не роняем систему: озвучиваем локальным Silero.
            # Результат НЕ кэшируем под ключом Edge, чтобы при следующем запросе снова попробовать Edge.
            print("Edge TTS недоступен, переключаюсь на Silero:", error)
            alias = next((key for key, full in EDGE_VOICES.items() if full == voice), voice)
            fallback_voice = FALLBACK_VOICES.get(alias, "baya")
            result = synthesize(text, emotion, "silero", fallback_voice, use_cache=use_cache, force=force)
            result.fallback = "edge→silero"
            return result
    elif engine == "silero":
        result = synthesize_silero(text, emotion, voice, audio_path)
    else:
        result = synthesize_f5(text, emotion, audio_path, nfe_step=nfe_step)

    meta_path.write_text(
        json.dumps(result.__dict__, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return result


def synthesize(text, emotion="no_emotion", engine="edge", voice="female", nfe_step=32,
               use_cache=True, force=False, allow_fallback=True):
    # Параллельные одинаковые запросы не должны писать один WAV/MP3 одновременно.
    key = cache_key(text, emotion, engine, voice, nfe_step)
    with _cache_locks_guard:
        lock = _cache_locks.setdefault(key, threading.RLock())
    with lock:
        return _synthesize(text, emotion, engine, voice, nfe_step, use_cache, force, allow_fallback)
