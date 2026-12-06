import os
import time
import uuid
import wave
from tempfile import TemporaryDirectory
from typing import Literal
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask

from tts_service.f5_engine import F5Engine
from tts.voice_sample import MAX_ENCODED_WAV, decode_sample

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = Path(os.getenv("F5_AUDIO_DIR") or ROOT / "audio_f5")


def wav_duration(path):
    with wave.open(str(path), "rb") as f:
        return f.getnframes() / f.getframerate()


@asynccontextmanager
async def lifespan(app):
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    print("Загружаю F5-TTS Russian...")
    start = time.time()
    app.state.engine = F5Engine()
    print("F5 готова за", round(time.time() - start, 1), "с. Эмоции:", app.state.engine.ready_emotions())
    yield


app = FastAPI(title="F5-TTS Russian", lifespan=lifespan)
if not os.getenv("AVATAR_DESKTOP"):
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-Audio-Duration", "X-Engine", "X-Emotion"],
    )


class Reference(BaseModel):
    audio: str = Field(max_length=MAX_ENCODED_WAV)
    transcript: str = Field(min_length=3, max_length=500)


class TTSIn(BaseModel):
    text: str = Field(min_length=1, max_length=6000)
    emotion: Literal["no_emotion", "joy", "sadness", "surprise", "fear", "anger"] = "no_emotion"
    speed: float | None = Field(default=None, ge=0.5, le=2.0)
    nfe_step: int = Field(default=32, ge=8, le=64)
    seed: int | None = None
    reference: Reference | None = None


@app.get("/health")
def health():
    engine = getattr(app.state, "engine", None)
    return {
        "status": "ok" if engine else "loading",
        "emotions": engine.ready_emotions() if engine else [],
    }


@app.post("/tts")
def synthesize(data: TTSIn):
    engine = getattr(app.state, "engine", None)
    if engine is None:
        raise HTTPException(status_code=503, detail="F5 ещё загружается")

    name = uuid.uuid4().hex[:12]
    out_path = OUT_DIR / f"{data.emotion}_{name}.wav"
    start = time.time()

    try:
        with TemporaryDirectory() as temporary:
            reference = None
            if data.reference:
                sample = decode_sample(data.reference.audio, data.reference.transcript)
                path = Path(temporary) / "reference.wav"
                path.write_bytes(sample.wav)
                reference = (path, sample.transcript)
            engine.synthesize(data.text, data.emotion, out_path, speed=data.speed,
                              nfe_step=data.nfe_step, seed=data.seed, reference=reference)
    except (ValueError, FileNotFoundError) as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except Exception as error:
        raise HTTPException(status_code=500, detail=f"Ошибка синтеза F5: {error}") from error

    seconds = round(time.time() - start, 2)
    print(f"F5: {data.emotion}, {len(data.text)} символов, {seconds} с")

    return FileResponse(
        out_path,
        media_type="audio/wav",
        background=BackgroundTask(out_path.unlink, missing_ok=True),
        headers={
            "X-Audio-Duration": str(round(wav_duration(out_path), 3)),
            "X-Engine": "f5",
            "X-Emotion": data.emotion,
            "X-Generation-Seconds": str(seconds),
        },
    )


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8001)
