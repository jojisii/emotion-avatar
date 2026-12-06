import asyncio
import json
import os
from contextlib import aclosing
from pathlib import Path

import edge_tts

from .styles import EDGE_PROSODY, EDGE_VOICES
from .text import normalize_text
from .types import TTSResult

MP3_BITRATE = 48_000
EDGE_TIMEOUT = 5.0


def resolve_voice(voice):
    return EDGE_VOICES.get(voice, voice)


# Edge отдаёт mp3 и события WordBoundary — из них получаем тайминги для липсинка
async def synthesize_edge(
    text,
    emotion="no_emotion",
    voice="female",
    out_path="audio/tts.mp3",
    rate=None,
    pitch=None,
    volume=None,
    retries=1,
    timeout=EDGE_TIMEOUT,
):
    emotion = emotion if emotion in EDGE_PROSODY else "no_emotion"
    default_rate, default_pitch, default_volume = EDGE_PROSODY[emotion]
    rate = rate or default_rate
    pitch = pitch or default_pitch
    volume = volume or default_volume
    voice_name = resolve_voice(voice)

    prepared = normalize_text(text)
    if not prepared:
        raise ValueError("После очистки от текста ничего не осталось")

    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_suffix(out_path.suffix + ".part")

    last_error = None
    for attempt in range(1, retries + 1):
        try:
            communicate = edge_tts.Communicate(
                prepared,
                voice_name,
                rate=rate,
                pitch=pitch,
                volume=volume,
                boundary="WordBoundary",
                connect_timeout=3,
                receive_timeout=5,
            )

            timings = []
            async with asyncio.timeout(timeout), aclosing(communicate.stream()) as stream:
                with open(tmp_path, "wb") as f:
                    async for chunk in stream:
                        if chunk["type"] == "audio":
                            f.write(chunk["data"])
                        elif chunk["type"] == "WordBoundary":
                            start = chunk["offset"] / 10_000_000
                            end = (chunk["offset"] + chunk["duration"]) / 10_000_000
                            timings.append({
                                "text": chunk["text"],
                                "start": round(start, 3),
                                "end": round(end, 3),
                            })

            if tmp_path.stat().st_size == 0:
                raise RuntimeError("Edge TTS вернул пустой аудиофайл")

            os.replace(tmp_path, out_path)
            duration = timings[-1]["end"] if timings else round(
                out_path.stat().st_size * 8 / MP3_BITRATE, 3
            )

            meta = {
                "engine": "edge",
                "emotion": emotion,
                "voice": voice_name,
                "rate": rate,
                "pitch": pitch,
                "volume": volume,
                "duration": duration,
                "timings": timings,
            }
            timings_path = Path(str(out_path) + ".timings.json")
            timings_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

            return TTSResult(
                audio_path=str(out_path),
                engine="edge",
                emotion=emotion,
                voice=voice_name,
                text=prepared,
                duration=duration,
                timings=timings,
            )
        except Exception as error:
            last_error = error
            tmp_path.unlink(missing_ok=True)
            if attempt < retries:
                await asyncio.sleep(0.4 * attempt)

    if isinstance(last_error, TimeoutError):
        raise RuntimeError(f"Edge TTS не завершил озвучку за {timeout:g} с.") from last_error
    raise RuntimeError(f"Edge TTS не вернул аудио: {last_error}") from last_error


def synthesize_edge_sync(*args, **kwargs):
    return asyncio.run(synthesize_edge(*args, **kwargs))
