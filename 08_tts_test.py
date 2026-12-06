"""Примеры Silero через действующий провайдер и общие настройки просодии."""
from pathlib import Path
from tts.silero_provider import synthesize_silero
from tts.styles import EMOTIONS, SILERO_SPEAKERS
if __name__ == '__main__':
    text = "Сегодня я получила результаты экзамена, их было 25 баллов."
    for emotion in EMOTIONS:
        print(synthesize_silero(text, emotion, 'kseniya', Path('audio') / f'emotion_{emotion}.wav'))
    for voice in SILERO_SPEAKERS:
        print(synthesize_silero(text, 'no_emotion', voice, Path('audio') / f'voice_{voice}.wav'))
