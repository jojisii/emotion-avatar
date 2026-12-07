import os
os.environ["PYTORCH_ENABLE_MPS_FALLBACK"] = "1"

import json
import re
import urllib.request
import numpy as np
import threading
import time
import uuid
from collections import defaultdict
from pathlib import Path
from typing import Literal

import torch
import uvicorn
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from pydantic import BaseModel, Field
from transformers import AutoTokenizer, AutoModelForSequenceClassification

from text_generation import MAX_CHAT_LENGTH, ChatRequest, GenerationRequest, chat_configuration, chat_events, chat_payload, chat_reply, generate_text
from tts import EDGE_VOICES, EMOTIONS, ENGINES, VOICE_CATALOG, synthesize
from tts.service import CACHE_DIR
from tts.f5_provider import synthesize_f5
import accounts
from research.common import ROOT, CLASSES, MODEL_DIRS, check_model, dataset_id, light_clean
from research.inference import probabilities, adjusted_probabilities, decide

classes = CLASSES
for path in MODEL_DIRS:
    check_model(path)
calibration_path = ROOT / "emotion_calibration.json"
calibration = json.loads(calibration_path.read_text(encoding="utf-8")) if calibration_path.exists() else {}
if calibration and calibration.get("dataset_id") != dataset_id():
    raise ValueError("Настройки эмоций относятся к старым данным. Запустите 08_calibrate.py.")
CONFIDENCE_THRESHOLD = float(calibration.get("threshold", 0.0))
CLASS_WEIGHTS = np.array([calibration.get("class_weights", {}).get(c, 1.0) for c in classes])
if not 0 <= CONFIDENCE_THRESHOLD <= 1 or not np.isfinite(CLASS_WEIGHTS).all() or (CLASS_WEIGHTS <= 0).any():
    raise ValueError("Некорректный порог или веса классов в emotion_calibration.json")
_inference_lock = threading.Lock()

WEB_DIR = Path(__file__).resolve().parent / "web"

if torch.backends.mps.is_available():
    device = torch.device("mps")
elif torch.cuda.is_available():
    device = torch.device("cuda")
else:
    device = torch.device("cpu")

models = []
for model_dir in MODEL_DIRS:
    tokenizer = AutoTokenizer.from_pretrained(model_dir)
    model = AutoModelForSequenceClassification.from_pretrained(model_dir)
    model.to(device)
    model.eval()
    models.append((tokenizer, model))

CACHE_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="Emotion Avatar API", lifespan=accounts.account_lifespan)
app.include_router(accounts.router)

if os.getenv("AVATAR_DESKTOP"):
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1"])

# Кто может обращаться к API из браузера. По умолчанию — все ("*"), удобно для демо.
# Для боевого сервера задайте переменные окружения, например:
#   ALLOWED_ORIGINS="https://mysite.ru,https://shop.example.com"
#   FRAME_ANCESTORS="https://mysite.ru https://shop.example.com"   (кому можно вставлять iframe)
ALLOWED_ORIGINS = [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "*").split(",") if o.strip()]
FRAME_ANCESTORS = os.environ.get("FRAME_ANCESTORS", "").strip()

if FRAME_ANCESTORS:
    @app.middleware("http")
    async def limit_framing(request, call_next):
        response = await call_next(request)
        response.headers["Content-Security-Policy"] = f"frame-ancestors {FRAME_ANCESTORS}"
        return response

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/audio", StaticFiles(directory=str(CACHE_DIR)), name="audio")
app.mount("/static", StaticFiles(directory=str(WEB_DIR)), name="static")


HYPOTHETICAL_ENDING = re.compile(
    r"[,;.!?—]\s*(?:(?:а|но)\s+)?если\s+[^.!?;…]+?"
    r"(?:,\s*(?:то\s+)?|\s+то\s+)(?:мне|нам|тебе|вам|ей|ему|им)\s+"
    r"(?:будет|станет)\s+[^,.;!?…\n]+[.!?…]*$", re.I,
)
HOPE_ENDING = re.compile(r"[,;.!?—]\s*(?:(?:и|а|но)\s+)?надеюсь\b[^.!?…]+[.!?…]*$", re.I)
STORY_OPENING = re.compile(
    r"\b(?:жил(?:а|и)?[- ]был(?:а|и)?|давным[- ]давно|в одном сказочном|однажды)\b", re.I
)
SAFE_RESOLUTION = re.compile(
    r"\b(?<!не )(?:наш[её]л|нашл[аи])(?:\s+свою)?\s+дорогу\s+домой"
    r"\b|\b(?<!не )вернул(?:ся|ась|ись)\s+домой\b"
    r"|\bвс[её]\s+закончилось\s+хорошо\b",
    re.I,
)


def reported_part(text):
    ending = HYPOTHETICAL_ENDING.search(text)
    if not ending:
        return None
    # Оставляем фактическую часть, если за ней сперва следует надежда, затем условное последствие.
    reported = text[:ending.start() + 1].rstrip(" ,;—")
    hope = HOPE_ENDING.search(reported)
    if hope:
        reported = reported[:hope.start() + 1].rstrip(" ,;—")
    return reported if any(char.isalnum() for char in reported) else None


def resolved_story_ending(text):
    if not STORY_OPENING.search(text[:160]):
        return None
    sentences = re.split(r"(?<=[.!?…])\s+", text)
    if len(sentences) < 3:
        return None
    ending = sentences[-1]
    return ending if SAFE_RESOLUTION.search(ending) else None


def predict_emotion(text):
    text = light_clean(text)
    if not text or not any(char.isalnum() for char in text):
        raise HTTPException(status_code=400, detail="Введите текст для определения эмоции")
    reported = reported_part(text)
    ending = resolved_story_ending(text)
    texts = [text, reported] if reported else [text]
    if ending:
        texts.append(ending)
    with _inference_lock:
        distributions = np.mean([probabilities(tokenizer, model, texts) for tokenizer, model in models], axis=0)
    probs = distributions[0]
    adjusted = adjusted_probabilities(probs, CLASS_WEIGHTS)
    best = int(adjusted.argmax())
    decisions = decide(distributions, CLASS_WEIGHTS, CONFIDENCE_THRESHOLD)
    final = int(decisions[0])
    decision_reason = "threshold" if final != best else None
    if reported and classes[final] in {"anger", "fear", "sadness"} and decisions[1] == 0:
        final = 0
        decision_reason = "conditional_context"
    if ending and classes[final] == "fear" and classes[int(decisions[-1])] in {"no_emotion", "joy"}:
        # Страх внутри сюжета не задаёт интонацию рассказчика, если опасность миновала.
        final = int(decisions[-1])
        decision_reason = "story_resolution"
    return {
        "emotion": classes[final],
        "raw_emotion": classes[best],
        "confidence": round(float(adjusted[final]), 3),
        "raw_confidence": round(float(adjusted[best]), 3),
        "threshold_applied": decision_reason == "threshold",
        "decision_reason": decision_reason,
        "probabilities": {c: round(float(adjusted[i]), 3) for i, c in enumerate(classes)},
        "model": "rubert-base + rubert-tiny2 (ensemble)",
    }


# тот же лимит, что и в поле ввода на странице (500), с небольшим запасом
MAX_TEXT_LENGTH = 1000


class TextIn(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT_LENGTH)


class TTSIn(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT_LENGTH)
    emotion: str | None = None
    engine: str = "edge"
    voice: str = "female"
    nfe_step: int = Field(default=32, ge=8, le=64)
    force: bool = False
    fallback: bool = True  # при сбое Edge озвучить Silero; False — вернуть ошибку, чтобы клиент сам решил


class SpeakIn(TTSIn):
    pass


class ChatSpeakIn(TTSIn):
    text: str = Field(min_length=1, max_length=MAX_CHAT_LENGTH)
    engine: Literal["silero", "edge"] = "silero"


class PersonalSpeakIn(ChatSpeakIn):
    engine: Literal["f5"] = "f5"


@app.get("/health")
def health():
    from tts import silero_provider
    from tts.f5_provider import F5_URL
    try:
        with urllib.request.urlopen(F5_URL.rstrip('/') + '/health', timeout=.5) as response:
            f5 = json.load(response)
    except Exception:
        f5 = {"status": "unavailable"}
    return {"status": "ok", "emotion": {"status": "ready", "models": len(models), "device": str(device),
            "dataset_id": dataset_id()}, "silero": {"status": "ready" if silero_provider._model is not None else "not_loaded"},
            "f5": f5, "edge": {"status": "not_checked", "requires_network": True}}


@app.get("/config")
def config():
    return {
        "emotions": EMOTIONS,
        "voices": EDGE_VOICES,  # старый формат, оставлен для совместимости
        "voice_catalog": VOICE_CATALOG,
        "engines": ENGINES,
        "emotion_model": "rubert-base + rubert-tiny2 (ensemble)",
        "device": str(device),
    }


@app.post("/generate")
def generate(data: GenerationRequest):
    try:
        return generate_text(data, use_installed=True)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.get("/chat/config")
def chat_config():
    return {
        **chat_configuration(),
        "voices": {engine: VOICE_CATALOG[engine] for engine in ("silero", "edge")},
    }


@app.post("/chat")
def chat(data: ChatRequest):
    try:
        return chat_reply(data)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.post("/chat/stream")
def chat_stream(data: ChatRequest):
    try:
        payload = chat_payload(data, stream=True)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    return StreamingResponse(
        (json.dumps(event, ensure_ascii=False) + "\n" for event in chat_events(payload)),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@app.get("/chat")
def chat_page():
    return FileResponse(WEB_DIR / "chat.html", headers={"Cache-Control": "no-store"})


@app.get("/live")
def legacy_live_page():
    return RedirectResponse("/studio/live", headers={"Cache-Control": "no-store"})


@app.get("/studio/live")
def live_page():
    return FileResponse(WEB_DIR / "live_studio.html", headers={"Cache-Control": "no-store"})


@app.get("/studio/output")
def live_output_page():
    return FileResponse(WEB_DIR / "live_output.html", headers={
        "Cache-Control": "no-store",
        "Permissions-Policy": "camera=(), microphone=()",
    })


@app.post("/emotion")
def detect_emotion(data: TextIn):
    return predict_emotion(data.text)


def run_tts(data, *, detect_explicit=True, personal=None):
    started = time.time()
    detection = predict_emotion(data.text) if detect_explicit or not data.emotion else None
    emotion = data.emotion or detection["emotion"]
    if emotion not in EMOTIONS:
        raise HTTPException(status_code=400, detail="Неизвестная эмоция: " + emotion)

    # старый виджет всегда присылал "female"/"male" — переводим на голос выбранного движка
    voice = data.voice
    if data.engine == "silero" and voice in ("female", "male"):
        voice = "baya" if voice == "female" else "aidar"

    try:
        if personal:
            owner, reference = personal
            path = accounts.audio_directory(owner) / f"{uuid.uuid4().hex}.wav"
            result = synthesize_f5(data.text, emotion, path, nfe_step=data.nfe_step, reference=reference)
        else:
            result = synthesize(
                data.text,
                emotion=emotion,
                engine=data.engine,
                voice=voice,
                nfe_step=data.nfe_step,
                force=data.force,
                allow_fallback=data.fallback,
            )
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error

    return {
        "text": result.text,
        "emotion": emotion,
        "confidence": None if data.emotion else detection["confidence"],
        "emotion_source": "explicit" if data.emotion else "model",
        "detection": detection,
        "probabilities": detection["probabilities"] if detection else {},
        "engine": result.engine,
        "voice": result.voice,
        "audio_url": ("/account/audio/" if personal else "/audio/") + Path(result.audio_path).name,
        "duration": result.duration,
        "timings": result.timings,
        "cached": result.cached,
        "fallback": result.fallback,
        "latency": round(time.time() - started, 2),
    }


@app.post("/tts")
def text_to_speech(data: TTSIn):
    return run_tts(data)


@app.post("/speak")
def speak(data: SpeakIn):
    return run_tts(data)


@app.post("/chat/speak")
def speak_chat_reply(data: ChatSpeakIn):
    return run_tts(data, detect_explicit=False)


@app.post("/account/speak")
def speak_personal(data: PersonalSpeakIn, request: Request, response: Response):
    accounts.same_origin(request)
    owner = accounts.user_id(request)
    response.headers["Cache-Control"] = "no-store"
    return run_tts(data, detect_explicit=False, personal=(owner, accounts.saved_voice(owner)))


@app.get("/")
def index():
    return FileResponse(WEB_DIR / "index.html")


@app.get("/embed")
def embed():
    return FileResponse(WEB_DIR / "embed.html")


@app.get("/compare")
def compare():
    has_personal_samples = all(
        (WEB_DIR / "audio" / "comparison" / f"f5_{emotion}.wav").is_file() for emotion in classes
    )
    page = (WEB_DIR / "compare.html").read_text(encoding="utf-8")
    return HTMLResponse(page.replace('data-f5-samples="true"', f'data-f5-samples="{str(has_personal_samples).lower()}"'))


@app.get("/widget.js")
def widget_js():
    return FileResponse(WEB_DIR / "widget.js", media_type="application/javascript")


# ---------------------------------------------------------------- опрос о качестве (шаг 10 плана)
SURVEY_FILE = accounts.DATA_DIR / "survey.jsonl"
_survey_lock = threading.Lock()


class SurveyIn(BaseModel):
    participant: str = Field(min_length=4, max_length=64)
    session_id: str = Field(default="", max_length=64)
    trial: int = Field(ge=0, le=200)
    text: str = Field(min_length=1, max_length=MAX_TEXT_LENGTH)
    emotion_true: str
    perceived: str  # какую эмоцию человек услышал/увидел, не зная текста
    engine: str
    voice: str = Field(max_length=64)
    character: str = Field(max_length=32)
    fallback: str = Field(default="", max_length=32)
    mos_voice: int = Field(ge=1, le=5)    # естественность голоса
    mos_match: int = Field(ge=1, le=5)    # соответствие интонации тексту
    mos_avatar: int = Field(ge=1, le=5)   # качество анимации аватара и липсинка


@app.post("/survey/response")
def survey_response(data: SurveyIn):
    if data.emotion_true not in EMOTIONS or data.perceived not in EMOTIONS:
        raise HTTPException(status_code=400, detail="Неизвестная эмоция")
    if data.engine not in ENGINES:
        raise HTTPException(status_code=400, detail="Неизвестный движок")
    row = data.model_dump()
    row["ts"] = int(time.time())
    SURVEY_FILE.parent.mkdir(parents=True, exist_ok=True)
    with _survey_lock:
        if data.session_id and SURVEY_FILE.exists():
            for line in SURVEY_FILE.read_text(encoding="utf-8", errors="replace").splitlines():
                try:
                    previous = json.loads(line)
                    if isinstance(previous, dict) and (previous.get('participant'), previous.get('session_id'), previous.get('trial')) == (data.participant, data.session_id, data.trial):
                        return {"ok": True, "duplicate": True}
                except ValueError:
                    continue
        with open(SURVEY_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
    return {"ok": True}


def _cluster_ci(items, key):
    groups = defaultdict(list)
    for row in items:
        groups[row['participant']].append(row[key])
    values = list(groups.values())
    mean = float(np.mean([v for group in values for v in group]))
    interval = None
    if len(values) > 1:
        rng = np.random.default_rng(42)
        sums = np.array([sum(g) for g in values])
        sizes = np.array([len(g) for g in values])
        indices = rng.integers(0, len(values), size=(1000, len(values)))
        estimates = sums[indices].sum(1) / sizes[indices].sum(1)
        interval = np.percentile(estimates, [2.5, 97.5]).round(2).tolist()
    return {"n": len(items), "participants": len(groups), "mean": round(mean, 2), "ci95": interval}


@app.get("/survey/summary")
def survey_summary():
    rows, invalid = [], 0
    with _survey_lock:
        lines = SURVEY_FILE.read_text(encoding="utf-8", errors="replace").splitlines() if SURVEY_FILE.exists() else []
    for line in lines:
        if not line.strip():
            continue
        try:
            row = SurveyIn.model_validate(json.loads(line)).model_dump()
            if row['engine'] not in ENGINES or row['emotion_true'] not in EMOTIONS or row['perceived'] not in EMOTIONS:
                raise ValueError('Неизвестная категория')
            rows.append(row)
        except (ValueError, TypeError):
            invalid += 1
    # ответы, где Edge не ответил и озвучил Silero, в статистику Edge не включаем
    valid = [r for r in rows if not r.get("fallback")]
    by_engine = defaultdict(list)
    for r in valid:
        by_engine[r["engine"]].append(r)
    engines = {}
    for engine, items in by_engine.items():
        engines[engine] = {
            "voice_naturalness": _cluster_ci(items, "mos_voice"),
            "emotion_match": _cluster_ci(items, "mos_match"),
            "avatar_quality": _cluster_ci(items, "mos_avatar"),
            "emotion_recognized": round(sum(r["perceived"] == r["emotion_true"] for r in items) / len(items), 3),
        }
    confusion = defaultdict(lambda: defaultdict(int))
    for r in valid:
        confusion[r["emotion_true"]][r["perceived"]] += 1
    return {
        "responses": len(rows),
        "invalid_rows": invalid,
        "participants": len({r["participant"] for r in rows}),
        "excluded_fallback": len(rows) - len(valid),
        "by_engine": engines,
        "confusion_true_to_perceived": confusion,
        "note": "MOS: среднее по шкале 1–5; 95% кластерный бутстрэп по участникам; распознавание эмоции по голосу и лицу",
    }


# Отдельный журнал сравнения голосов: последняя ревизия заменяет прежние оценки сессии.
COMPARE_FILE = accounts.DATA_DIR / "voice_comparison.jsonl"
_compare_lock = threading.Lock()
COMPARE_VOICES = {"f5", "edge_f", "edge_m", "silero"}


class ComparisonIn(BaseModel):
    participant: str = Field(min_length=4, max_length=64)
    session_id: str = Field(min_length=4, max_length=64)
    revision: int = Field(ge=0, le=9007199254740991)
    ratings: dict[str, int] = Field(default_factory=dict, max_length=24)
    comment: str = Field(default="", max_length=2000)


def _validate_comparison(data):
    for key, rating in data.ratings.items():
        voice, separator, emotion = key.partition(":")
        if not separator or voice not in COMPARE_VOICES or emotion not in EMOTIONS or not 1 <= rating <= 5:
            raise ValueError("Оценка должна иметь известный голос, эмоцию и значение от 1 до 5")
    return data


def _comparison_rows():
    rows, invalid = [], 0
    lines = COMPARE_FILE.read_text(encoding="utf-8", errors="replace").splitlines() if COMPARE_FILE.exists() else []
    for line in lines:
        if not line.strip():
            continue
        try:
            rows.append(_validate_comparison(ComparisonIn.model_validate(json.loads(line))).model_dump())
        except (ValueError, TypeError):
            invalid += 1
    return rows, invalid


@app.post("/compare/response")
def comparison_response(data: ComparisonIn):
    try:
        _validate_comparison(data)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    row = data.model_dump()
    with _compare_lock:
        rows, _ = _comparison_rows()
        for previous in rows:
            if (previous['participant'], previous['session_id'], previous['revision']) == (data.participant, data.session_id, data.revision):
                if previous != row:
                    raise HTTPException(status_code=409, detail="Эта версия уже сохранена с другими оценками. Повторите сохранение.")
                return {"ok": True, "revision": data.revision, "duplicate": True}
        COMPARE_FILE.parent.mkdir(parents=True, exist_ok=True)
        with open(COMPARE_FILE, 'a', encoding='utf-8') as stream:
            stream.write(json.dumps({**row, 'ts': int(time.time())}, ensure_ascii=False) + "\n")
    return {"ok": True, "revision": data.revision}


@app.get("/compare/summary")
def comparison_summary():
    with _compare_lock:
        rows, invalid = _comparison_rows()
    latest = {}
    for row in rows:
        key = (row['participant'], row['session_id'])
        if key not in latest or row['revision'] > latest[key]['revision']:
            latest[key] = row
    by_voice = defaultdict(list)
    for row in latest.values():
        for key, rating in row['ratings'].items():
            voice, emotion = key.split(':')
            by_voice[voice].append({'participant': row['participant'], 'emotion': emotion, 'rating': rating})
    return {
        'ratings': sum(len(items) for items in by_voice.values()),
        'participants': len({r['participant'] for r in latest.values() if r['ratings']}),
        'sessions': len(latest), 'invalid_rows': invalid,
        'by_voice': {voice: _cluster_ci(items, 'rating') for voice, items in by_voice.items()},
        'note': 'Открытая оценка естественности 1–5. Учитывается последняя версия каждой сессии; прежние оценки и повторы не увеличивают число ответов.',
    }


@app.get("/gallery")
def gallery():
    return FileResponse(WEB_DIR / "avatars_gallery.html")


@app.get("/survey")
def survey_page():
    has_f5 = (
        os.getenv("ENABLE_F5") != "0"
        and (ROOT / "refs" / "wav" / "no_emotion.wav").is_file()
        and (ROOT / "models" / "f5_russian" / "model_last_inference.safetensors").is_file()
    )
    page = (WEB_DIR / "survey.html").read_text(encoding="utf-8")
    if not has_f5:
        page = page.replace('data-default-engines="edge,silero,f5"', 'data-default-engines="silero"')
    return HTMLResponse(page)


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)
