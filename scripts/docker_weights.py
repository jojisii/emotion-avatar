"""Подготовить два классификатора из локальных файлов или архива выпуска."""
import os
import shutil
import sys
import tempfile
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import BadZipFile, ZipFile


MODEL_FILES = ("config.json", "experiment.json", "model.safetensors", "tokenizer.json", "tokenizer_config.json")
FILES = tuple(Path(model) / name for model in ("base", "tiny") for name in MODEL_FILES)


def extract_weights(archive, destination):
    with ZipFile(archive) as models:
        for relative in FILES:
            target = destination / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            with models.open("artifacts/models/" + relative.as_posix()) as source, target.open("wb") as file:
                shutil.copyfileobj(source, file)


def install_weights(project, destination, archive_url=""):
    local = project / "artifacts" / "models"
    if all((local / relative).is_file() for relative in FILES):
        for relative in FILES:
            target = destination / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(local / relative, target)
        return
    for archive in (project / "emotion-models.zip", project / "submission" / "emotion-models.zip"):
        if archive.is_file():
            extract_weights(archive, destination)
            return
    if not archive_url or urlsplit(archive_url).scheme != "https":
        raise RuntimeError("Положите emotion-models.zip рядом с Dockerfile или укажите публичный HTTPS-адрес архива.")
    with urllib.request.urlopen(archive_url, timeout=90) as response, tempfile.TemporaryFile() as archive:
        shutil.copyfileobj(response, archive)
        extract_weights(archive, destination)


if __name__ == "__main__":
    try:
        install_weights(Path(sys.argv[1]), Path(sys.argv[2]), os.getenv("MODEL_ARCHIVE_URL", ""))
    except (OSError, KeyError, BadZipFile, RuntimeError) as error:
        sys.exit(f"Не удалось подготовить веса: {error}\n"
                 "Если выпуск GitHub закрыт, скачайте emotion-models.zip из Releases и положите рядом с Dockerfile.")
