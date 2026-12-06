from dataclasses import dataclass, field


@dataclass
class TTSResult:
    audio_path: str
    engine: str
    emotion: str
    voice: str
    text: str
    duration: float
    timings: list = field(default_factory=list)
    cached: bool = False
    fallback: str = ""  # например "edge→silero", если основной движок не ответил
