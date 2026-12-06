import re
import threading
import wave
from pathlib import Path
from xml.sax.saxutils import escape

import numpy as np

from .f5_provider import estimate_timings
from .styles import SILERO_PROSODY, SILERO_SPEAKERS
from .text import chunk_text, normalize_text
from .types import TTSResult

SAMPLE_RATE = 48000
MODEL_ID = "v5_5_ru"
PAUSE_SECONDS = 0.18  # пауза между предложениями при склейке

_model = None
_lock = threading.Lock()


# модель грузим один раз при первом запросе (ленивая загрузка),
# чтобы API стартовал быстро, даже если Silero не нужен
def _get_model():
    global _model
    if _model is not None:
        return _model

    import torch

    hub_dir = Path(torch.hub.get_dir()) / "snakers4_silero-models_master"
    kwargs = dict(model="silero_tts", language="ru", speaker=MODEL_ID, trust_repo=True)
    try:
        # если репозиторий уже скачан — работаем без интернета
        if hub_dir.exists():
            model, _ = torch.hub.load(str(hub_dir), source="local", **kwargs)
        else:
            model, _ = torch.hub.load("snakers4/silero-models", **kwargs)
    except Exception as error:
        raise RuntimeError(f"Не удалось загрузить Silero: {error}") from error

    model.to(torch.device("cpu"))
    _model = model
    return _model


# Silero читает только русские буквы и знаки препинания
def prepare_for_silero(text):
    text = normalize_text(text).lower()
    text = re.sub(r"[^а-яё\s.,!?:;\-]", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def _ssml(text, rate, pitch):
    return f'<speak><prosody rate="{rate}" pitch="{pitch}">{escape(text)}</prosody></speak>'


def _save_wav(samples, path):
    data = (np.clip(samples, -1.0, 1.0) * 32767).astype(np.int16)
    with wave.open(str(path), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(SAMPLE_RATE)
        f.writeframes(data.tobytes())


def synthesize_silero(text, emotion="no_emotion", voice="baya", out_path="audio/tts_silero.wav"):
    if voice not in SILERO_SPEAKERS:
        raise ValueError(f"Неизвестный голос Silero: {voice}")

    prepared = prepare_for_silero(text)
    if not re.search(r"[а-яё]", prepared):
        raise ValueError("Silero озвучивает только русский текст: после очистки не осталось русских слов")

    rate, pitch = SILERO_PROSODY.get(emotion, SILERO_PROSODY["no_emotion"])
    pieces = []
    pause = np.zeros(int(SAMPLE_RATE * PAUSE_SECONDS), dtype=np.float32)
    with _lock:
        model = _get_model()
        for chunk in chunk_text(prepared, max_chars=250):
            if not re.search(r"[а-яё]", chunk):
                continue
            audio = model.apply_tts(
                ssml_text=_ssml(chunk, rate, pitch),
                speaker=voice,
                sample_rate=SAMPLE_RATE,
            )
            pieces.append(audio.numpy().astype(np.float32))
            pieces.append(pause)

    if not pieces:
        raise ValueError("Не удалось получить аудио для этого текста")

    samples = np.concatenate(pieces[:-1])  # без лишней паузы в конце
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    _save_wav(samples, out_path)

    duration = round(len(samples) / SAMPLE_RATE, 3)
    return TTSResult(
        audio_path=str(out_path),
        engine="silero",
        emotion=emotion,
        voice=voice,
        text=prepared,
        duration=duration,
        timings=estimate_timings(prepared, duration),
    )
