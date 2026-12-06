"""
Обучение классификатора форм рта (виземы А/И/У/Е/О) по спектру звука.

Зачем: раньше рот открывался только по громкости. Чтобы выбирать ФОРМУ рта (как в аниме),
учим маленькую модель отличать гласные по доле энергии в 6 частотных полосах.
Данные синтезируем сами: изолированные гласные голосами Silero (5 дикторов × 3 темпа/высоты)
и голосами Edge TTS (если есть интернет и macOS-утилита afconvert для декодирования mp3).

Запуск:   ./venv/bin/python scripts/train_visemes.py
Результат: печатает точность на «чужих» голосах (leave-one-voice-out) и JSON с весами,
           который вставляется в web/js/visemes.js (константа MODEL).
"""
import asyncio
import json
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

N, HOP = 1024, 512                                # окно БПФ, как у AnalyserNode в браузере (fftSize = 1024)
EDGES = [150, 400, 700, 1100, 1800, 3000, 5500]   # границы 6 полос, Гц
CLASSES = ["A", "I", "U", "E", "O"]
TEXT = {"A": "а-а-а-а-а-а.", "I": "и-и-и-и-и-и.", "U": "у-у-у-у-у-у.", "E": "э-э-э-э-э-э.", "O": "о-о-о-о-о-о."}
SILERO_SPEAKERS = ["aidar", "baya", "kseniya", "eugene", "xenia"]
SILERO_STYLES = [("medium", "medium"), ("slow", "low"), ("fast", "high")]
EDGE_VOICES = {
    "svetlana": "ru-RU-SvetlanaNeural", "dmitry": "ru-RU-DmitryNeural",
    "ava": "en-US-AvaMultilingualNeural", "emma": "en-US-EmmaMultilingualNeural",
    "andrew": "en-US-AndrewMultilingualNeural", "brian": "en-US-BrianMultilingualNeural",
}
WINDOW = np.blackman(N)  # AnalyserNode использует окно Блэкмана


def features(signal, sample_rate):
    """Для каждого звучащего кадра: log10(доля энергии в полосе), 6 чисел."""
    rows = []
    freqs = np.fft.rfftfreq(N, 1 / sample_rate)
    for start in range(0, len(signal) - N, HOP):
        frame = signal[start:start + N]
        if np.sqrt((frame ** 2).mean()) < 0.05:      # пауза — пропускаем
            continue
        power = np.abs(np.fft.rfft(frame * WINDOW)) ** 2
        energy = np.array([power[(freqs >= EDGES[i]) & (freqs < EDGES[i + 1])].sum() for i in range(6)])
        rows.append(np.log10(energy / (energy.sum() + 1e-12) + 1e-3))
    return np.array(rows)


def silero_clips():
    from tts.silero_provider import SAMPLE_RATE, _get_model
    model = _get_model()
    for speaker in SILERO_SPEAKERS:
        for vowel, text in TEXT.items():
            for rate, pitch in SILERO_STYLES:
                ssml = f'<speak><prosody rate="{rate}" pitch="{pitch}">{text}</prosody></speak>'
                audio = model.apply_tts(ssml_text=ssml, speaker=speaker, sample_rate=SAMPLE_RATE)
                yield speaker, vowel, audio.numpy(), SAMPLE_RATE


async def edge_clips():
    import edge_tts
    tmp = Path(tempfile.mkdtemp())
    for name, voice in EDGE_VOICES.items():
        for vowel, text in TEXT.items():
            mp3, wav = tmp / f"{name}_{vowel}.mp3", tmp / f"{name}_{vowel}.wav"
            try:
                with open(mp3, "wb") as f:
                    async for chunk in edge_tts.Communicate(text, voice).stream():
                        if chunk["type"] == "audio":
                            f.write(chunk["data"])
                subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16@24000", str(mp3), str(wav)], check=True)
            except Exception as error:  # нет сети / нет afconvert / Edge не вернул звук — просто пропускаем клип
                print("  пропуск", name, vowel, "-", type(error).__name__)
                continue
            with wave.open(str(wav)) as w:
                pcm = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
                yield name, vowel, pcm, w.getframerate()


def main():
    clips = list(silero_clips())
    try:
        clips += asyncio.run(_collect(edge_clips()))
    except Exception as error:
        print("Edge-голоса пропущены:", error)

    X, y, voice = [], [], []
    for name, vowel, signal, rate in clips:
        f = features(signal, rate)
        if len(f):
            X.append(f)
            y += [CLASSES.index(vowel)] * len(f)
            voice += [name] * len(f)
    X, y, voice = np.vstack(X), np.array(y), np.array(voice)
    print("кадров:", len(y), "| голосов:", len(set(voice)))

    mu, sd = X.mean(0), X.std(0) + 1e-9
    Z = (X - mu) / sd

    # честная проверка: учимся на всех голосах, кроме одного, проверяем на нём
    predicted, scores = np.zeros_like(y), {}
    for held in np.unique(voice):
        train, test = voice != held, voice == held
        fold_mu = X[train].mean(0)
        fold_sd = X[train].std(0) + 1e-9
        model = LogisticRegression(max_iter=2000).fit((X[train] - fold_mu) / fold_sd, y[train])
        predicted[test] = model.predict((X[test] - fold_mu) / fold_sd)
        scores[held] = accuracy_score(y[test], predicted[test])
    print("точность на невиданных голосах:", {k: round(v, 2) for k, v in scores.items()})
    print("среднее: %.3f (случайно было бы 0.2)" % np.mean(list(scores.values())))
    print("матрица ошибок (строки — истина, столбцы — прогноз):", CLASSES)
    print(confusion_matrix(y, predicted))

    final = LogisticRegression(max_iter=2000).fit(Z, y)
    print(json.dumps({
        "edges": EDGES, "classes": CLASSES,
        "mu": mu.round(4).tolist(), "sd": sd.round(4).tolist(),
        "w": final.coef_.round(3).tolist(), "b": final.intercept_.round(3).tolist(),
    }))


async def _collect(agen):
    return [item async for item in agen]


if __name__ == "__main__":
    main()
