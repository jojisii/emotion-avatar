import base64
import json
import os
import re
import urllib.error
import urllib.request
import wave
from pathlib import Path
from urllib.parse import urlsplit

import numpy as np

from .styles import F5_SPEED
from .text import normalize_text
from .types import TTSResult

F5_URL = os.environ.get("F5_URL", "http://127.0.0.1:8001")
F5_TIMEOUT = int(os.environ.get("F5_TIMEOUT", "600"))


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


# у F5 нет word-boundary, поэтому раскладываем слова по длительности пропорционально
def estimate_timings(text, duration):
    words = re.findall(r"\S+", text)
    if not words or duration <= 0:
        return []

    weights = [len(word) + 1 for word in words]
    total = sum(weights)
    timings = []
    current = 0.0
    for word, weight in zip(words, weights):
        part = duration * weight / total
        timings.append({
            "text": word,
            "start": round(current, 3),
            "end": round(current + part, 3),
        })
        current += part
    return timings


def wav_duration(path):
    with wave.open(str(path), "rb") as f:
        return f.getnframes() / f.getframerate()


# F5 отдаёт тихий звук (RMS ≈ 0.05 против ≈ 0.12 у Silero). Выравниваем до RMS 0.10,
# не допуская клиппинга (пик ≤ 0.9) и слишком сильного усиления шума (не более ×4).
def normalize_loudness(path, target_rms=0.10, max_peak=0.9, max_gain=4.0):
    with wave.open(str(path), "rb") as f:
        params = f.getparams()
        raw = f.readframes(f.getnframes())
    if params.sampwidth != 2:
        return
    samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768
    rms = float(np.sqrt((samples ** 2).mean())) or 1e-6
    peak = float(np.abs(samples).max()) or 1e-6
    gain = min(target_rms / rms, max_peak / peak, max_gain)
    if abs(gain - 1) < 0.05:
        return
    out = (np.clip(samples * gain, -1, 1) * 32767).astype(np.int16)
    with wave.open(str(path), "wb") as f:
        f.setparams(params)
        f.writeframes(out.tobytes())


def synthesize_f5(text, emotion="no_emotion", out_path="audio/tts_f5.wav", speed=None, nfe_step=32, seed=None,
                  reference=None):
    prepared = normalize_text(text)
    if not prepared:
        raise ValueError("После очистки от текста ничего не осталось")

    fields = {
        "text": prepared,
        "emotion": emotion,
        "speed": speed or F5_SPEED.get(emotion, 1.0),
        "nfe_step": nfe_step,
        "seed": seed,
    }
    open_request = urllib.request.urlopen
    if reference:
        if urlsplit(F5_URL).hostname not in ("127.0.0.1", "::1", "localhost"):
            raise RuntimeError("Для личного голоса запустите F5 на том же компьютере.")
        open_request = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect()).open
        fields["reference"] = {
            "audio": base64.b64encode(reference.wav).decode("ascii"),
            "transcript": reference.transcript,
        }
    payload = json.dumps(fields).encode("utf-8")

    request = urllib.request.Request(
        F5_URL.rstrip("/") + "/tts",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        with open_request(request, timeout=F5_TIMEOUT) as response:
            audio = response.read()
            duration = float(response.headers.get("X-Audio-Duration", 0))
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"F5-сервис вернул {error.code}: {detail}") from error
    except urllib.error.URLError as error:
        raise RuntimeError(
            f"F5-сервис недоступен по {F5_URL}. Запусти его: "
            "./venv_tts/bin/python -m uvicorn tts_service.f5_app:app --port 8001"
        ) from error

    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(audio)
    normalize_loudness(out_path)

    if duration <= 0:
        duration = wav_duration(out_path)

    return TTSResult(
        audio_path=str(out_path),
        engine="f5",
        emotion=emotion,
        voice="personal" if reference else "f5_russian",
        text=prepared,
        duration=round(duration, 3),
        timings=estimate_timings(prepared, duration),
    )
