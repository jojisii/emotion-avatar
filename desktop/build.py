"""Build a portable macOS or Windows edition using local, platform-matched runtimes."""
import argparse
import importlib.util
import json
import os
import platform
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
TITLE = "Эмоциональный аватар"
MAC = sys.platform == "darwin"
WINDOWS = sys.platform == "win32"
IGNORE = shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store", "test", "tests")
PINNED_REF_FILES = ("config.json", "experiment.json", "model.safetensors", "tokenizer.json", "tokenizer_config.json")


def python_details(path):
    code = "import json,sys,sysconfig;print(json.dumps([sys.base_prefix, sysconfig.get_path('purelib'), sys.version_info[:2], __import__('platform').machine()]))"
    base, packages, version, architecture = json.loads(subprocess.check_output([path, "-c", code], text=True))
    if architecture != platform.machine():
        raise ValueError(f"{path}: нужна архитектура {platform.machine()}, получена {architecture}")
    return Path(base), Path(packages), tuple(version)


def copy(source, destination):
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, destination)


def relocate_framework(base, dest, files):
    prefix = f"{base}/"
    for binary in files:
        listing = subprocess.check_output(["otool", "-L", binary], text=True)
        dependencies = dict.fromkeys(re.findall(r"^\s+(/[^\n]+?) \(compatibility version", listing, re.M))
        changes = []
        for dependency in dependencies:
            if dependency.startswith(prefix):
                relative = os.path.relpath(dest / dependency[len(prefix):], binary.parent)
                changes.extend(("-change", dependency, "@loader_path/" + relative))
        if changes:
            binary.chmod(0o755)
            subprocess.run(["install_name_tool", *changes, binary], check=True, capture_output=True)
            subprocess.run(["codesign", "--force", "--sign", "-", binary], check=True, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL)


def copy_runtime(python, dest):
    base, packages, version = python_details(python)
    if MAC:
        executable = f"python{version[0]}.{version[1]}"
        lib = Path("lib") / executable
        shutil.copytree(base / lib, dest / lib, ignore=shutil.ignore_patterns("site-packages", "__pycache__", "test", "tests", "idlelib", "tkinter"))
        embedded = base / "Resources/Python.app/Contents/MacOS/Python"
        copy(embedded, dest / "bin" / "python")
        copy(base / "Python", dest / "Python")
        for library in (base / "lib").glob("*.dylib"):
            if not library.name.startswith("libpython"):
                copy(library, dest / "lib" / library.name)
        files = [dest / "bin" / "python", dest / "Python", *(dest / "lib").glob("*.dylib"), *(dest / lib / "lib-dynload").glob("*.so")]
        relocate_framework(base, dest, files)
        target_packages = dest / lib / "site-packages"
    else:
        dest.mkdir()
        for source in base.iterdir():
            if source.is_file() and source.suffix.lower() in {".exe", ".dll", ".txt"}:
                copy(source, dest / source.name)
        for folder in ("DLLs", "Lib"):
            shutil.copytree(base / folder, dest / folder, ignore=shutil.ignore_patterns("site-packages", "__pycache__", "test", "tests"))
        target_packages = dest / "Lib" / "site-packages"
    if packages == base / "Lib" / "site-packages" or base in packages.parents:
        raise ValueError("Для сборки укажите отдельное виртуальное окружение проекта.")
    shutil.copytree(packages, target_packages, symlinks=True, ignore=IGNORE)
    return target_packages


def copy_qt(qt_site, packages):
    if (packages / "PySide6" / "QtWebEngineWidgets.abi3.so").is_file() or (packages / "PySide6" / "QtWebEngineWidgets.pyd").is_file():
        return
    for name in ("PySide6", "shiboken6"):
        shutil.copytree(qt_site / name, packages / name, dirs_exist_ok=True, symlinks=True, ignore=IGNORE)


def copy_project(project, args):
    for name in ("accounts.py", "emotion_api.py", "emotion_calibration.json", "text_generation.py", "data/prepared/manifest.json"):
        copy(ROOT / name, project / name)
    for folder in ("tts", "tts_service", "research"):
        shutil.copytree(ROOT / folder, project / folder, ignore=IGNORE)
    for name in ("account_import.py", "launcher.py", "serve.py"):
        copy(ROOT / "desktop" / name, project / "desktop" / name)
    shutil.copytree(ROOT / "web", project / "web", ignore=shutil.ignore_patterns(".DS_Store", "f5", "f5_*.wav"))
    shutil.copytree(ROOT / "docs" / "licenses", project / "licenses")
    copy(ROOT / "docs" / "SOURCES.md", project / "licenses" / "SOURCES.md")
    for model in ("base", "tiny"):
        for name in PINNED_REF_FILES:
            file = Path("artifacts/models") / model / name
            copy(ROOT / file, project / file)
    for name in ("model_last_inference.safetensors", "vocab.txt"):
        copy(args.f5_weights / name, project / "models" / "f5_russian" / name)
    for name in ("config.yaml", "pytorch_model.bin"):
        copy(args.vocos / name, project / "resources" / "vocos" / name)
    if args.silero.is_dir():
        top = project / "resources/torch/hub/snakers4_silero-models_master"
        shutil.copytree(args.silero, top, ignore=shutil.ignore_patterns(".git", "__pycache__", "*.pt"))
        copy(args.silero / "src/silero/model/v5_5_ru.pt", top / "src/silero/model/v5_5_ru.pt")
    manifest = project / "web/audio/comparison/manifest.json"
    records = [row for row in json.loads(manifest.read_text(encoding="utf-8")) if row["voice"] != "f5"]
    manifest.write_text(json.dumps(records, ensure_ascii=False), encoding="utf-8")
    refs = {row["emotion"]: {"audio": f"web/audio/comparison/silero_{row['emotion']}.wav", "text": row["text"]}
            for row in records if row["voice"] == "silero"}
    (project / "resources" / "f5-refs.json").write_text(json.dumps(refs, ensure_ascii=False), encoding="utf-8")


def mac_launcher(bundle):
    info = {
        "CFBundleExecutable": "EmotionAvatar",
        "CFBundleIdentifier": "org.emotionavatar.desktop",
        "CFBundleName": "Emotion Avatar",
        "CFBundleDisplayName": TITLE,
        "CFBundlePackageType": "APPL",
        "CFBundleShortVersionString": "1.0",
        "CFBundleVersion": "1",
        "LSMinimumSystemVersion": "14.0",
        "NSCameraUsageDescription": "Камера передаёт мимику зафиксированного ведущего персонажу.",
        "NSMicrophoneUsageDescription": "Микрофон управляет движением рта и позволяет записать свой голос.",
        "NSHighResolutionCapable": True,
    }
    with (bundle / "Contents" / "Info.plist").open("wb") as file:
        plistlib.dump(info, file)
    launch = bundle / "Contents" / "MacOS" / "EmotionAvatar"
    launch.parent.mkdir()
    subprocess.run(["clang", "-mmacosx-version-min=14.0", "-O2", ROOT / "desktop" / "macos.c", "-o", launch], check=True)
    subprocess.run(["codesign", "--force", "--sign", "-", bundle], check=True)


def build(args):
    # Signing needs a local directory outside Finder/iCloud syncing.
    with tempfile.TemporaryDirectory(prefix="avatar-build-") as temp:
        archive = MAC and args.output.suffix.lower() == ".zip"
        name = f"{args.output.stem}.app" if archive else args.output.name
        bundle = Path(temp) / name
        files = bundle / "Contents" / "Resources" if MAC else bundle
        project = files / "project"
        copy_project(project, args)
        packages = copy_runtime(args.python, files / "runtime")
        copy_qt(args.qt_site, packages)
        copy_runtime(args.python_f5, files / "runtime-f5")
        shutil.copytree(args.ollama_dir, files / "ollama", symlinks=True, ignore=IGNORE)
        if MAC:
            mac_launcher(bundle)
        else:
            compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework/v4.0.30319/csc.exe"
            subprocess.run([compiler, "/nologo", "/target:winexe", "/reference:System.Windows.Forms.dll",
                            f"/out:{bundle / 'Emotion Avatar.exe'}", ROOT / "desktop" / "windows.cs"], check=True)
        if archive:
            artifact = Path(temp) / args.output.name
            subprocess.run(["ditto", "-c", "-k", "--keepParent", bundle, artifact], check=True)
            shutil.move(artifact, args.output)
        else:
            shutil.move(bundle, args.output)


def main():
    if not (MAC or WINDOWS):
        raise SystemExit("Собирайте приложение в целевой системе macOS или Windows.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--python", type=Path, default=sys.executable)
    parser.add_argument("--python-f5", type=Path, default=ROOT / ("venv_tts/Scripts/python.exe" if WINDOWS else "venv_tts/bin/python"))
    parser.add_argument("--qt-site", type=Path)
    parser.add_argument("--ollama-dir", type=Path, default=Path("/Applications/Ollama.app/Contents/Resources") if MAC else None)
    parser.add_argument("--f5-weights", type=Path, default=ROOT / "models/f5_russian")
    parser.add_argument("--vocos", type=Path, required=True)
    parser.add_argument("--silero", type=Path, default=Path.home() / ".cache/torch/hub/snakers4_silero-models_master")
    parser.add_argument("--output", type=Path, default=ROOT / "dist" / ("Emotion Avatar macOS.zip" if MAC else "Emotion Avatar"))
    args = parser.parse_args()
    args.output = args.output.resolve()
    if MAC and args.output.suffix.lower() not in {".app", ".zip"}:
        parser.error("Укажите .zip для передачи или .app для локальной проверки вне синхронизируемой папки.")
    if args.output.exists():
        parser.error(f"Уже существует {args.output}. Укажите новый путь для сборки.")
    if sys.version_info[:2] != (3, 13) or python_details(args.python)[2] != (3, 13) or python_details(args.python_f5)[2] != (3, 12):
        parser.error("Нужны Python 3.13 для интерфейса и API и Python 3.12 для F5.")
    if args.qt_site is None:
        qt = importlib.util.find_spec("PySide6")
        if qt is None:
            parser.error("Установите PySide6 в среду сборки или укажите --qt-site.")
        args.qt_site = Path(qt.origin).parent.parent
    if args.ollama_dir is None or not (args.ollama_dir / ("ollama.exe" if WINDOWS else "ollama")).is_file():
        parser.error("Укажите --ollama-dir с официальным дистрибутивом Ollama.")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    build(args)
    print(args.output)


if __name__ == "__main__":
    main()
