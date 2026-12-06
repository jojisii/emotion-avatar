"""Примеры Edge через действующий провайдер и общие настройки просодии."""
from pathlib import Path
from tts.edge_provider import synthesize_edge_sync
from tts.styles import EMOTIONS
if __name__ == '__main__':
    text = "Сегодня я получила результаты экзамена, их было 25 баллов."
    for emotion in EMOTIONS:
        print(synthesize_edge_sync(text, emotion, 'female', Path('audio_edge') / f'emotion_{emotion}.mp3'))
