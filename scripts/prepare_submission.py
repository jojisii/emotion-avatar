"""Подготовить чистую копию проекта и отдельный архив весов для GitHub."""
import argparse
import json
import shutil
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
FILES = (
    ".gitignore", "emotion_api.py", "accounts.py", "text_generation.py", "emotion_calibration.json",
    "requirements.txt", "requirements-demo.txt", "requirements-f5.txt", "run.sh",
    "Dockerfile", ".dockerignore", "compose.yaml", "DOCKER.md", "DESKTOP.md", ".github/workflows/windows-desktop.yml",
    "README.md", "RESULTS.md", "EMBED.md", "docs/SOURCES.md", "docs/QUICKSTART.md",
    "docs/PUBLISH.md", "data/results.csv", "data/legacy/results.csv",
    "coursework/coursework.pdf", "coursework/coursework-latex.zip",
    "data/train.csv", "data/test.csv", "data/prepared/manifest.json",
    "data/prepared/train.csv", "data/prepared/validation.csv", "data/prepared/test.csv",
    "data/generation/template/attempts.csv",
)
MODEL_FILES = ("config.json", "experiment.json", "model.safetensors", "tokenizer.json", "tokenizer_config.json")
SOURCE_DIRS = ("desktop", "research", "tts", "tts_service", "tests")
WEB_EXCLUSIONS = {"audio/f5"}


def copy_file(source, destination, relative=None):
    target = destination / (relative if relative is not None else source.relative_to(ROOT))
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)


def prepare(destination):
    code = destination / "emotion-avatar"
    for name in FILES:
        copy_file(ROOT / name, code)
    for path in sorted(ROOT.glob("[0-9][0-9]*.py")):
        copy_file(path, code)
    for name in SOURCE_DIRS:
        for path in sorted((ROOT / name).rglob("*")):
            if path.suffix in {".py", ".cjs", ".c", ".cs", ".ps1"} and path.is_file():
                copy_file(path, code)
    for path in sorted((ROOT / "scripts").glob("*.py")):
        copy_file(path, code)
    for path in sorted((ROOT / "plots" / "research").glob("*")):
        if path.suffix in {".png", ".txt", ".json", ".csv"} and path.is_file():
            copy_file(path, code)
    for path in sorted((ROOT / "web").rglob("*")):
        relative = path.relative_to(ROOT / "web").as_posix()
        if any(relative.startswith(f"{folder}/") for folder in WEB_EXCLUSIONS):
            continue
        if relative.startswith("audio/comparison/f5_"):
            continue
        if path.is_file() and path.suffix in {".html", ".js", ".css", ".txt", ".json", ".wav", ".mp3"}:
            copy_file(path, code)
    manifest = code / "web" / "audio" / "comparison" / "manifest.json"
    records = json.loads(manifest.read_text(encoding="utf-8"))
    manifest.write_text(json.dumps([row for row in records if row["voice"] != "f5"], ensure_ascii=False, indent=2) + "\n",
                        encoding="utf-8")

    licenses = sorted((ROOT / "docs" / "licenses").glob("*.txt"))
    for path in licenses:
        copy_file(path, code)
    with ZipFile(destination / "emotion-models.zip", "w", compression=ZIP_DEFLATED, compresslevel=1) as archive:
        for model in ("base", "tiny"):
            for name in MODEL_FILES:
                relative = Path("artifacts") / "models" / model / name
                archive.write(ROOT / relative, relative)
        for path in [ROOT / "docs" / "SOURCES.md", *licenses]:
            archive.write(path, path.relative_to(ROOT))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", nargs="?", type=Path, default=ROOT / "submission")
    args = parser.parse_args()
    output = args.output.resolve()
    if output.exists():
        parser.error("Папка уже существует. Укажите новое имя.")
    with tempfile.TemporaryDirectory(prefix="avatar-submission-", dir=output.parent) as temp:
        prepared = Path(temp) / "result"
        prepared.mkdir()
        prepare(prepared)
        prepared.rename(output)
    print(f"Код для GitHub — {output / 'emotion-avatar'}")
    print(f"Архив для Releases — {output / 'emotion-models.zip'}")


if __name__ == "__main__":
    main()
