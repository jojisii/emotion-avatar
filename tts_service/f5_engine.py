import os
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

import json
import threading
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
import torchaudio
from f5_tts.api import F5TTS
from f5_tts.infer.utils_infer import preprocess_ref_audio_text

from tts_service.f5_compat import install
install()

from tts.styles import F5_SPEED
from tts.text import normalize_text


# torchaudio 2.11 читает только через torchcodec, которому нужен FFmpeg.
# Референсы у нас всегда WAV, поэтому читаем их напрямую через libsndfile.
def _soundfile_load(uri, *args, **kwargs):
    data, sample_rate = sf.read(str(uri), always_2d=True, dtype="float32")
    return torch.from_numpy(data.T), sample_rate


torchaudio.load = _soundfile_load

ROOT = Path(__file__).resolve().parents[1]
CKPT_FILE = ROOT / "models" / "f5_russian" / "model_last_inference.safetensors"
VOCAB_FILE = ROOT / "models" / "f5_russian" / "vocab.txt"
REFS_FILE = Path(os.environ.get("F5_REFS_FILE", str(ROOT / "refs" / "refs.json")))
DEVICE = os.environ.get("F5_DEVICE") or ("mps" if torch.backends.mps.is_available() else "cpu")

# F5 считает длительность реплики по темпу референса и иногда заканчивает
# ровно на последнем сэмпле, обрезая финальный слог. Даём запас и потом
# убираем только хвостовую тишину, чтобы речь звучала естественно.
DURATION_MARGIN = float(os.environ.get("F5_DURATION_MARGIN", "1.10"))
TAIL_SECONDS = float(os.environ.get("F5_TAIL_SECONDS", "0.35"))


def _silent(*_args, **_kwargs):
    return None


def _trim_tail(path, keep=0.18):
    data, sr = sf.read(path, always_2d=True, dtype="float32")
    if len(data) == 0:
        return

    mono = np.abs(data).max(axis=1)
    frame = max(1, int(sr * 0.02))
    usable = len(mono) - len(mono) % frame
    if usable <= 0:
        return
    energy = mono[:usable].reshape(-1, frame).max(axis=1)
    threshold = max(0.006, float(energy.max()) * 0.03)
    loud = np.flatnonzero(energy > threshold)
    if len(loud) == 0:
        return

    end = min(len(data), (int(loud[-1]) + 1) * frame + int(keep * sr))
    data = data[:end].copy()

    fade = min(len(data), int(sr * 0.025))
    if fade > 1:
        data[-fade:] *= np.linspace(1.0, 0.0, fade, dtype="float32")[:, None]

    # короткий хвост тишины, чтобы финальный слог не обрывался на полуслове
    data = np.concatenate([data, np.zeros((int(sr * 0.2), data.shape[1]), dtype="float32")])
    sf.write(path, data, sr)


class F5Engine:
    def __init__(self):
        if not CKPT_FILE.exists():
            raise FileNotFoundError(f"Нет чекпоинта F5: {CKPT_FILE}")
        if not VOCAB_FILE.exists():
            raise FileNotFoundError(f"Нет vocab-файла F5: {VOCAB_FILE}")

        self.model = F5TTS(
            model="F5TTS_v1_Base",
            ckpt_file=str(CKPT_FILE),
            vocab_file=str(VOCAB_FILE),
            device=DEVICE,
        )
        print("F5 устройство:", DEVICE)
        self.lock = threading.Lock()
        self.refs = self._load_refs()

    @staticmethod
    def _load_refs():
        refs = json.loads(REFS_FILE.read_text(encoding="utf-8"))
        if not refs.get("no_emotion", {}).get("audio"):
            raise RuntimeError(
                "Нет опорного референса no_emotion. Запиши его и запусти scripts/prepare_refs.py."
            )

        missing = [name for name, ref in refs.items() if not ref.get("audio")]
        if missing:
            print("Нет референсов для:", ", ".join(missing), "— использую no_emotion")
        return refs

    def ready_emotions(self):
        return [name for name, ref in self.refs.items() if ref.get("audio")]

    def synthesize(self, text, emotion, out_path, speed=None, nfe_step=32, seed=None):
        emotion = emotion if emotion in self.refs else "no_emotion"
        ref = self.refs[emotion]
        if not ref.get("audio"):
            print(f"Нет референса для {emotion}, использую no_emotion")
            emotion = "no_emotion"
            ref = self.refs[emotion]
        prepared = normalize_text(text)
        if not prepared:
            raise ValueError("После очистки от текста ничего не осталось")

        ref_file = ROOT / ref["audio"]
        if not ref_file.exists():
            raise FileNotFoundError(f"Нет аудио референса: {ref_file}")

        speed = speed or F5_SPEED.get(emotion, 1.0)
        out_path = Path(out_path)
        out_path.parent.mkdir(parents=True, exist_ok=True)

        # Повторяем расчёт F5, но с запасом: предварительная обработка
        # кэшируется, поэтому infer возьмёт ровно тот же референс.
        ref_audio, ref_text_ready = preprocess_ref_audio_text(
            str(ref_file), ref["text"], show_info=_silent
        )
        ref_info = sf.info(ref_audio)
        ref_seconds = ref_info.frames / ref_info.samplerate
        ref_bytes = max(1, len(ref_text_ready.encode("utf-8")))
        gen_bytes = max(1, len(prepared.encode("utf-8")))
        gen_seconds = ref_seconds * gen_bytes / ref_bytes / speed
        fix_duration = ref_seconds + gen_seconds * DURATION_MARGIN + TAIL_SECONDS

        # одна модель на процесс — не даём двум запросам считать одновременно
        with self.lock:
            self.model.infer(
                ref_file=str(ref_file),
                ref_text=ref["text"],
                gen_text=prepared,
                speed=speed,
                nfe_step=nfe_step,
                cfg_strength=2.0,
                sway_sampling_coef=-1,
                fix_duration=fix_duration,
                file_wave=str(out_path),
                remove_silence=False,
                seed=seed,
            )

        _trim_tail(out_path)
        return out_path
