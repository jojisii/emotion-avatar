import json
import shutil
import subprocess
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REFS_FILE = ROOT / "refs" / "refs.json"
RAW_DIR = ROOT / "refs" / "raw"
WAV_DIR = ROOT / "refs" / "wav"

AUDIO_EXTENSIONS = [".m4a", ".wav", ".aiff", ".aif", ".caf", ".mp3", ".flac"]
MIN_SECONDS = 3.0
MAX_SECONDS = 15.0


def find_raw_file(emotion):
    for extension in AUDIO_EXTENSIONS:
        path = RAW_DIR / (emotion + extension)
        if path.exists():
            return path
    return None


# перекодируем в 24 кГц mono 16 бит — формат, с которым стабильно работает F5
def convert_to_wav(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    command = [
        "afconvert",
        "-f", "WAVE",
        "-d", "LEI16@24000",
        "-c", "1",
        str(source),
        str(target),
    ]
    result = subprocess.run(command, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "afconvert завершился с ошибкой")


def wav_info(path):
    with wave.open(str(path), "rb") as f:
        frames = f.getnframes()
        rate = f.getframerate()
        channels = f.getnchannels()
        seconds = frames / rate if rate else 0
    return seconds, rate, channels


def main():
    if not shutil.which("afconvert"):
        raise SystemExit("Не найден afconvert. Он входит в macOS, проверь PATH.")

    refs = json.loads(REFS_FILE.read_text(encoding="utf-8"))
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    WAV_DIR.mkdir(parents=True, exist_ok=True)

    missing = []
    ready = []

    for emotion, entry in refs.items():
        source = find_raw_file(emotion)
        if source is None:
            missing.append(emotion)
            entry["audio"] = None
            continue

        target = WAV_DIR / (emotion + ".wav")
        print(f"[{emotion}] {source.name} -> {target.relative_to(ROOT)}")
        convert_to_wav(source, target)

        seconds, rate, channels = wav_info(target)
        print(f"    длительность {seconds:.1f} с, {rate} Гц, каналов: {channels}")
        if seconds < MIN_SECONDS:
            print(f"    ВНИМАНИЕ: короче {MIN_SECONDS:.0f} с — F5 нужно больше речи для клонирования")
        if seconds > MAX_SECONDS:
            print(f"    ВНИМАНИЕ: длиннее {MAX_SECONDS:.0f} с — лучше 5–10 с")

        entry["audio"] = str(target.relative_to(ROOT))
        ready.append(emotion)

    REFS_FILE.write_text(json.dumps(refs, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print("\nГотовы референсы:", ", ".join(ready) if ready else "нет")
    if missing:
        print("Не хватает файлов для:", ", ".join(missing))
        print("\nКак записать:")
        print("1. Запиши каждую фразу в Voice Memos или QuickTime (5–10 секунд, тихая комната).")
        print("2. Сохрани файлы в refs/raw/ с именами:", ", ".join(e + ".m4a" for e in missing))
        print("3. Запусти этот скрипт ещё раз.")
        print("\nФразы и подсказки:")
        for emotion in missing:
            entry = refs[emotion]
            print(f"\n[{emotion}] {entry['hint']}")
            print(f"  «{entry['text']}»")
    else:
        print("Все шесть референсов готовы, можно запускать F5.")


if __name__ == "__main__":
    main()
