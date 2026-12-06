import base64
import binascii
import io
import wave
from dataclasses import dataclass

import numpy as np


MAX_WAV_BYTES = 24_000 * 2 * 15 + 44
MAX_ENCODED_WAV = 4 * ((MAX_WAV_BYTES + 2) // 3)


@dataclass(frozen=True)
class VoiceSample:
    wav: bytes
    transcript: str


def decode_sample(encoded, transcript):
    transcript = ' '.join(transcript.split())
    if not any('а' <= char <= 'я' or char == 'ё' for char in transcript.lower()):
        raise ValueError('Укажите точный текст записи на русском языке.')
    try:
        if len(encoded) > MAX_ENCODED_WAV:
            raise ValueError()
        wav = base64.b64decode(encoded, validate=True)
        if len(wav) > MAX_WAV_BYTES:
            raise ValueError()
        with wave.open(io.BytesIO(wav), 'rb') as audio:
            if (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) != (1, 2, 24_000):
                raise ValueError()
            frames = audio.getnframes()
            samples = np.frombuffer(audio.readframes(frames), dtype='<i2').astype(np.float32)
    except (ValueError, wave.Error, EOFError, binascii.Error) as error:
        raise ValueError('Нужна запись WAV, моно, 24 кГц, до 15 секунд.') from error
    if not 3 * 24_000 <= frames <= 15 * 24_000 or samples.size != frames:
        raise ValueError('Запишите от 3 до 15 секунд речи.')
    if np.sqrt(np.mean(samples ** 2)) < 100:
        raise ValueError('Запись слишком тихая. Проверьте микрофон и запишите ещё раз.')
    return VoiceSample(wav, transcript)
