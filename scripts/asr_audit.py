"""
Объективная проверка разборчивости озвучки: синтез → распознавание речи (Whisper) → WER.

WER (word error rate) — доля неверно распознанных слов относительно исходного текста. Чем ближе к 0, тем лучше
голос произносит слова. Результат зависит от конкретных фраз, дикторов и ошибок самого распознавателя.

Нужен macOS (afconvert для декодирования mp3), интернет (Edge, первая загрузка Whisper ≈ 500 МБ).
Запуск:  ./venv/bin/python scripts/asr_audit.py [папка_для_временных_файлов]
Ограничение: Whisper сам ошибается, а выборка небольшая — это оценка, а не точная метрика.
"""
import os, sys, re, time, json, subprocess, wave, asyncio, numpy as np, torch
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from scipy.signal import resample_poly
from num2words import num2words
from transformers import pipeline
from tts.edge_provider import synthesize_edge
from tts.silero_provider import synthesize_silero
from tts.text import normalize_text
import os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'cache', 'asr_audit')
os.makedirs(SC + '/asr', exist_ok=True)
ITEMS = [("Сегодня мне пришли результаты экзамена, их было двадцать пять баллов.", "no_emotion"),
 ("Ура! Я наконец-то сдал экзамен, это просто замечательно!", "joy"),
 ("Мне очень грустно, всё закончилось совсем не так, как хотелось.", "sadness"),
 ("Это возмутительно! Сколько можно повторять одно и то же?", "anger"),
 ("Автобус отправляется со второй платформы каждые двадцать минут.", "no_emotion")]
VOICES = [("silero", "baya"), ("edge", "ru-RU-SvetlanaNeural"), ("edge", "ru-RU-DmitryNeural"), ("edge", "en-US-AvaMultilingualNeural"),
          ("edge", "en-US-EmmaMultilingualNeural"), ("edge", "en-US-AndrewMultilingualNeural"), ("edge", "en-US-BrianMultilingualNeural"),
          ("silero", "baya"), ("silero", "aidar")]
VOICES = list(dict.fromkeys(VOICES))
asr = pipeline("automatic-speech-recognition", model="openai/whisper-small", device="mps" if torch.backends.mps.is_available() else "cpu")
def norm(t):
    t = t.lower().replace("ё", "е").replace("-", " ")
    t = re.sub(r"\d+", lambda m: num2words(int(m.group()), lang="ru"), t)
    return re.sub(r"[^а-яa-z\s]", " ", t).split()
def wer(ref, hyp):
    d = list(range(len(hyp) + 1))
    for i, r in enumerate(ref, 1):
        prev, d[0] = d[0], i
        for j, h in enumerate(hyp, 1):
            cur = min(d[j] + 1, d[j - 1] + 1, prev + (r != h)); prev, d[j] = d[j], cur
    return d[len(hyp)] / max(1, len(ref))
def load16k(path):
    if path.endswith(".mp3"):
        w = path[:-4] + ".wav"; subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16@16000", path, w], check=True); path = w
    f = wave.open(path); a = np.frombuffer(f.readframes(f.getnframes()), dtype=np.int16).astype(np.float32) / 32768; sr = f.getframerate()
    return resample_poly(a, 16000, sr).astype(np.float32) if sr != 16000 else a
async def main():
    res = {}
    for eng, v in VOICES:
        wers, fails, ex = [], 0, []
        for i, (text, emo) in enumerate(ITEMS):
            out = f"{SC}/asr/{v}_{i}" + (".mp3" if eng == "edge" else ".wav")
            try:
                if eng == "edge": await synthesize_edge(text, emo, v, out, retries=3)
                else: synthesize_silero(text, emo, v, out)
            except Exception as e:
                fails += 1; continue
            hyp = asr({"raw": load16k(out), "sampling_rate": 16000}, generate_kwargs={"language": "russian", "task": "transcribe"})["text"]
            ref = norm(normalize_text(text)); h = norm(hyp); w = wer(ref, h); wers.append(w)
            if w > 0.2: ex.append((text[:40], " ".join(h)))
        res[v] = (wers, fails)
        print(f"{eng}/{v:32s} ok={len(wers)}/{len(ITEMS)} fails={fails}  WER mean={np.mean(wers) if wers else float('nan'):.3f}  worst={max(wers) if wers else float('nan'):.2f}", flush=True)
        for e in ex[:2]: print("     ", e)
if __name__ == "__main__":
    asyncio.run(main())
