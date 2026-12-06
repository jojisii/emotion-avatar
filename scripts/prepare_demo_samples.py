"""Готовит WAV для /compare с одинаковой нормализацией громкости всех голосов.
Исходные записи не изменяются. Для Silero нужен ранее скачанный голос либо сеть.
"""
import json
import soundfile as sf
import sys
import wave
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np
from tts.f5_provider import normalize_loudness
from tts.silero_provider import synthesize_silero

ROOT = Path(__file__).resolve().parents[1]
PHRASES = {
    'joy': 'Я так рад, это просто отличная новость! Всё наконец получилось.',
    'sadness': 'Мне очень грустно. Всё пошло совсем не так, как хотелось.',
    'anger': 'Это возмутительно! Сколько можно повторять одно и то же?',
    'fear': 'Мне страшно. Я не знаю, что будет дальше, и это очень тревожит.',
    'surprise': 'Не может быть! Вот это неожиданность, я просто не верю своим глазам!',
    'no_emotion': 'Сегодня мне пришли результаты экзамена, их было двадцать пять баллов.',
}


def rms(path):
    with wave.open(str(path)) as f:
        if f.getsampwidth() != 2:
            raise ValueError('Ожидается PCM16')
        x = np.frombuffer(f.readframes(f.getnframes()), dtype=np.int16).astype(float) / 32768
    return float(np.sqrt(np.mean(x*x)))


def main():
    out = ROOT / 'web/audio/comparison'
    out.mkdir(parents=True, exist_ok=True)
    manifest = []
    for emotion, text in PHRASES.items():
        for voice in ['f5', 'edge_f', 'edge_m', 'silero']:
            target = out / f'{voice}_{emotion}.wav'
            if voice == 'silero':
                synthesize_silero(text, emotion, 'baya', target)
            elif voice == 'f5':
                target.write_bytes((ROOT / f'web/audio/f5/{emotion}.wav').read_bytes())
            else:
                gender = 'female' if voice == 'edge_f' else 'male'
                audio, rate = sf.read(ROOT / f'web/audio/edge/{gender}_{emotion}.mp3', always_2d=True)
                sf.write(target, audio.mean(axis=1), rate, subtype='PCM_16')
            before = rms(target)
            normalize_loudness(target)
            manifest.append(dict(voice=voice, emotion=emotion, text=text, rms_before=before, rms_after=rms(target)))
            print(manifest[-1], flush=True)
    (out / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
