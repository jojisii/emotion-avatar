EMOTIONS = ["no_emotion", "joy", "sadness", "surprise", "fear", "anger"]

# просодия Edge TTS: (темп, высота, громкость)
EDGE_PROSODY = {
    "no_emotion": ("+0%", "+0Hz", "+0%"),
    "joy": ("+8%", "+12Hz", "+3%"),
    "sadness": ("-15%", "-18Hz", "-8%"),
    "surprise": ("+4%", "+22Hz", "+4%"),
    "fear": ("+12%", "+10Hz", "-4%"),
    "anger": ("+8%", "-8Hz", "+8%"),
}

# у F5 высота задаётся референсом, поэтому здесь только темп
F5_SPEED = {
    "no_emotion": 1.0,
    "joy": 1.06,
    "sadness": 0.90,
    "surprise": 1.02,
    "fear": 1.08,
    "anger": 1.04,
}

ENGINES = ["edge", "silero", "f5"]

# короткий id голоса -> настоящее имя голоса Edge TTS
# "female"/"male" оставлены для обратной совместимости со старым виджетом
EDGE_VOICES = {
    "female": "ru-RU-SvetlanaNeural",
    "male": "ru-RU-DmitryNeural",
    "ava": "en-US-AvaMultilingualNeural",  # не показывается в списке: на проверке (Whisper) искажает слова, напр. «возмутительно»
    "emma": "en-US-EmmaMultilingualNeural",
    "andrew": "en-US-AndrewMultilingualNeural",
    "brian": "en-US-BrianMultilingualNeural",
}

# Silero: диктор модели v5_5_ru. Работает офлайн, эмоция задаётся SSML-просодией
SILERO_SPEAKERS = ["aidar", "baya", "kseniya", "xenia", "eugene"]

# просодия Silero: (темп, высота) в терминах SSML
SILERO_PROSODY = {
    "no_emotion": ("medium", "medium"),
    "joy": ("fast", "high"),
    "sadness": ("slow", "low"),
    "surprise": ("medium", "x-high"),
    "fear": ("fast", "high"),
    "anger": ("fast", "low"),
}

# каталог голосов для интерфейса: движок -> список {id, name, gender, note}
VOICE_CATALOG = {
    "edge": [
        {"id": "female", "name": "Светлана", "gender": "f", "note": "русский, нейроголос"},
        {"id": "male", "name": "Дмитрий", "gender": "m", "note": "русский, нейроголос"},
        {"id": "emma", "name": "Эмма", "gender": "f", "note": "мультиязычный"},
        {"id": "andrew", "name": "Эндрю", "gender": "m", "note": "мультиязычный"},
        {"id": "brian", "name": "Брайан", "gender": "m", "note": "мультиязычный"},
    ],
    "silero": [
        {"id": "baya", "name": "Бая", "gender": "f", "note": "офлайн"},
        {"id": "kseniya", "name": "Ксения", "gender": "f", "note": "офлайн"},
        {"id": "xenia", "name": "Ксюша", "gender": "f", "note": "офлайн"},
        {"id": "aidar", "name": "Айдар", "gender": "m", "note": "офлайн"},
        {"id": "eugene", "name": "Евгений", "gender": "m", "note": "офлайн"},
    ],
    "f5": [
        {"id": "f5_russian", "name": "Мой голос", "gender": "-", "note": "клон по референсам"},
    ],
}


def is_valid_voice(engine, voice):
    if engine == "f5":
        return True
    if engine == "silero":
        return voice in SILERO_SPEAKERS
    # для Edge допускаем и короткий id, и полное имя голоса из нашего списка
    return voice in EDGE_VOICES or voice in EDGE_VOICES.values()


def default_voice(engine):
    return {"edge": "female", "silero": "baya", "f5": "f5_russian"}[engine]
