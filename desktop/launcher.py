"""Desktop window for the existing avatar web application."""
import json
import os
import shutil
import socket
import sqlite3
import sys
import time
import urllib.request
from pathlib import Path

from PySide6.QtCore import QLockFile, QProcess, QProcessEnvironment, QStandardPaths, QTimer, Qt, QUrl
from PySide6.QtGui import QAction, QDesktopServices, QKeySequence, QShortcut
from PySide6.QtWidgets import QApplication, QFileDialog, QLabel, QMainWindow, QMessageBox, QPushButton, QToolBar
from PySide6.QtWebEngineCore import QWebEnginePage, QWebEngineProfile, QWebEngineSettings, QWebEnginePermission
from PySide6.QtWebEngineWidgets import QWebEngineView

from account_import import import_accounts


TITLE = "Эмоциональный аватар"
VERSION = "1.2"
MODEL = "gemma4:e4b-it-q4_K_M"
MODEL_NAMES = {MODEL.casefold(), "gemma4:e4b"}
ROOT = Path(__file__).resolve().parents[1]
BUNDLE = ROOT.parent
API_PORT = 8765
API = f"http://127.0.0.1:{API_PORT}"
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def python_bin(runtime):
    if sys.platform == "win32":
        return runtime / "python.exe"
    return runtime / "bin" / "python"


def spare_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def api_json(url, *, timeout=.2):
    try:
        with OPENER.open(url, timeout=timeout) as response:
            return json.load(response)
    except (OSError, ValueError):
        return None


def previous_account_db():
    return next(
        (parent / "data/private/accounts.sqlite3" for parent in (ROOT, *ROOT.parents)
         if (parent / "emotion_api.py").is_file() and (parent / "data/private/accounts.sqlite3").is_file()),
        None,
    )


class LocalPage(QWebEnginePage):
    def __init__(self, owner, view):
        super().__init__(owner.profile, view)
        self.owner = owner
        self.view = view
        self.permissionRequested.connect(self.request_permission)
        self.fullScreenRequested.connect(self.request_full_screen)
        self.exit_full_screen = QShortcut(QKeySequence(Qt.Key.Key_Escape), view)
        self.exit_full_screen.setContext(Qt.ShortcutContext.WindowShortcut)
        self.exit_full_screen.activated.connect(lambda: self.triggerAction(QWebEnginePage.WebAction.ExitFullScreen))
        self.exit_full_screen.setEnabled(False)

    def acceptNavigationRequest(self, url, kind, is_main_frame):
        if not is_main_frame or url.scheme() in {"about", "data", "blob"}:
            return True
        if url.scheme() == "http" and url.host() == "127.0.0.1" and url.port() == API_PORT:
            return True
        if kind == QWebEnginePage.NavigationType.NavigationTypeLinkClicked and url.scheme() in {"http", "https"}:
            QDesktopServices.openUrl(url)
        return False

    def request_permission(self, permission):
        url = permission.origin()
        allowed = {
            QWebEnginePermission.PermissionType.MediaAudioCapture,
            QWebEnginePermission.PermissionType.MediaVideoCapture,
            QWebEnginePermission.PermissionType.MediaAudioVideoCapture,
        }
        if url.host() != "127.0.0.1" or url.port() != API_PORT or permission.permissionType() not in allowed:
            permission.deny()
            return
        answer = QMessageBox.question(self.owner, TITLE, "Разрешить доступ к камере или микрофону для живого аватара?")
        if answer == QMessageBox.StandardButton.Yes:
            permission.grant()
        else:
            permission.deny()

    def request_full_screen(self, request):
        request.accept()
        self.exit_full_screen.setEnabled(request.toggleOn())
        if request.toggleOn():
            self.view.window().showFullScreen()
        else:
            self.view.window().showNormal()

    def createWindow(self, _kind):
        popup = self.owner.web_view()
        popup.setWindowTitle("Аватар для стрима")
        popup.resize(720, 720)
        popup.show()
        return popup.page()


class Window(QMainWindow):
    def __init__(self, state):
        super().__init__()
        self.state = state
        self.profile = QWebEngineProfile("avatar", self)
        self.profile.setPersistentStoragePath(str(state / "browser"))
        self.profile.setCachePath(str(state / "browser-cache"))
        self.profile.downloadRequested.connect(self.save_download)
        self.profile.settings().setAttribute(QWebEngineSettings.WebAttribute.FullScreenSupportEnabled, True)
        self.popups = []
        self.children_to_stop = []
        self.ready = False
        self.gemma_download = None
        self.account_db = self.state / "data/private/accounts.sqlite3"
        self.setWindowTitle(f"{TITLE} {VERSION}")
        self.resize(1240, 850)
        toolbar = QToolBar()
        toolbar.setMovable(False)
        self.addToolBar(toolbar)
        self.status = QLabel("Запускаю приложение…")
        toolbar.addWidget(self.status)
        self.download = QPushButton("Скачать Gemma")
        self.download.hide()
        self.download.clicked.connect(self.download_gemma)
        toolbar.addWidget(self.download)
        browser = QAction("Открыть в браузере", self)
        browser.triggered.connect(lambda: QDesktopServices.openUrl(QUrl(API + "/")))
        toolbar.addAction(browser)
        logs = QAction("Журналы", self)
        logs.triggered.connect(lambda: QDesktopServices.openUrl(QUrl.fromLocalFile(str(state))))
        toolbar.addAction(logs)
        self.import_action = QAction("Перенести аккаунты", self)
        self.import_action.setEnabled(False)
        self.import_action.triggered.connect(self.import_previous_accounts)
        toolbar.addAction(self.import_action)
        self.view = self.web_view(main=True)
        self.setCentralWidget(self.view)

    def web_view(self, *, main=False):
        view = QWebEngineView(self if main else None)
        page = LocalPage(self, view)
        # Keep the originating views and their pages alive for separate OBS windows.
        view.setPage(page)
        if not main:
            view.setAttribute(Qt.WidgetAttribute.WA_DeleteOnClose)
            self.popups.append(view)
            view.destroyed.connect(lambda _obj=None: self.popups.remove(view))
        return view

    def save_download(self, download):
        target, _ = QFileDialog.getSaveFileName(self, "Сохранить файл", download.downloadFileName())
        if target:
            path = Path(target)
            download.setDownloadDirectory(str(path.parent))
            download.setDownloadFileName(path.name)
            download.accept()

    def import_previous_accounts(self):
        selected, _ = QFileDialog.getOpenFileName(
            self, "Выберите базу аккаунтов прежней версии", str(previous_account_db() or Path.home()),
            "База аккаунтов (*.sqlite3)"
        )
        if not selected:
            return
        try:
            imported, skipped = import_accounts(Path(selected), self.account_db)
        except (OSError, sqlite3.Error):
            QMessageBox.warning(self, TITLE, "Не удалось прочитать базу аккаунтов. Выберите accounts.sqlite3 прежней версии.")
            return
        QMessageBox.information(
            self, TITLE, f"Перенесено аккаунтов: {imported}. Уже были в приложении: {skipped}. "
            "Для входа используйте прежний пароль."
        )
        if imported:
            self.view.reload()

    def process(self, name, executable, args, settings):
        process = QProcess(self)
        environment = QProcessEnvironment.systemEnvironment()
        for key, value in settings.items():
            environment.insert(key, str(value))
        process.setProcessEnvironment(environment)
        process.setWorkingDirectory(str(ROOT))
        process.setProgram(str(executable))
        process.setArguments([str(arg) for arg in args])
        process.setProcessChannelMode(QProcess.ProcessChannelMode.MergedChannels)
        process.setStandardOutputFile(str(self.state / f"{name}.log"))
        process.errorOccurred.connect(lambda _: self.statusBar().showMessage(f"{name}: {process.errorString()}", 15000))
        self.children_to_stop.append(process)
        process.start()
        return process

    def start_services(self):
        if api_json(API + "/config"):
            QMessageBox.critical(self, TITLE, f"Порт {API_PORT} занят. Закройте другой экземпляр сервиса.")
            self.close()
            return
        f5_port = spare_port()
        self.ollama_url = "http://127.0.0.1:11434"
        bundled_ollama = BUNDLE / "ollama" / ("ollama.exe" if sys.platform == "win32" else "ollama")
        self.ollama = bundled_ollama if bundled_ollama.is_file() else shutil.which("ollama")
        if api_json(self.ollama_url + "/api/tags", timeout=1) is None and self.ollama:
            self.ollama_url = f"http://127.0.0.1:{spare_port()}"
            self.process("ollama", self.ollama, ["serve"], self.ollama_env())
        main_runtime = BUNDLE / "runtime"
        f5_runtime = BUNDLE / "runtime-f5"
        refs = ROOT / "resources" / "f5-refs.json"
        common = {
            "AVATAR_DATA_DIR": self.state / "data",
            "AVATAR_CACHE_DIR": self.state / "cache",
            "F5_REFS_FILE": refs if refs.is_file() else ROOT / "refs" / "refs.json",
            "PYTHONNOUSERSITE": "1",
            "PYTHONDONTWRITEBYTECODE": "1",
            "PYTHONUNBUFFERED": "1",
            "PYTHONUTF8": "1",
            "PYTHONIOENCODING": "utf-8",
            "PYTHONPATH": str(ROOT),
            "AVATAR_DESKTOP": "1",
        }
        main_python = python_bin(main_runtime) if main_runtime.is_dir() else sys.executable
        f5_python = python_bin(f5_runtime) if f5_runtime.is_dir() else python_bin(ROOT / "venv_tts")
        self.f5_process = None
        if Path(f5_python).exists():
            f5_env = {**common, "F5_AUDIO_DIR": self.state / "f5-audio", "MPLCONFIGDIR": self.state / "matplotlib"}
            if (ROOT / "resources" / "vocos").is_dir():
                f5_env["F5_VOCODER_DIR"] = ROOT / "resources" / "vocos"
            if f5_runtime.is_dir():
                f5_env["PYTHONHOME"] = f5_runtime
            self.f5_process = self.process("f5", f5_python, [ROOT / "desktop" / "serve.py", "f5", f5_port], f5_env)
        self.f5_url = f"http://127.0.0.1:{f5_port}"
        self.started = time.monotonic()
        main_env = {**common, "F5_URL": self.f5_url, "OLLAMA_URL": self.ollama_url,
                    "OLLAMA_CHAT_MODEL": MODEL, "ALLOWED_ORIGINS": API}
        bundled_torch = ROOT / "resources" / "torch"
        if bundled_torch.is_dir():
            main_env["TORCH_HOME"] = bundled_torch
        if main_runtime.is_dir():
            main_env["PYTHONHOME"] = main_runtime
        self.api_process = self.process("api", main_python, [ROOT / "desktop" / "serve.py", "api", API_PORT], main_env)
        self.timer = QTimer(self)
        self.timer.timeout.connect(self.poll)
        self.timer.start(1400)
        self.model_timer = QTimer(self)
        self.model_timer.timeout.connect(self.refresh_model_status)
        self.model_timer.start(5000)
        self.status.setText("Загружаю классификаторы и голосовые движки…")

    def ollama_env(self):
        return {"OLLAMA_HOST": self.ollama_url.removeprefix("http://")}

    def poll(self):
        if not self.ready and self.api_process.state() == QProcess.ProcessState.NotRunning:
            self.status.setText("Сервис не запустился. Подробности в api.log.")
            self.timer.stop()
            return
        if not self.ready and api_json(API + "/config"):
            self.ready = True
            self.import_action.setEnabled(True)
            source = previous_account_db()
            if source:
                try:
                    imported, _ = import_accounts(source, self.account_db, only_if_empty=True)
                    if imported:
                        self.statusBar().showMessage("Старые аккаунты перенесены. Войдите с прежним паролем.", 15000)
                except (OSError, sqlite3.Error):
                    self.statusBar().showMessage("Старую базу можно выбрать через «Перенести аккаунты».", 15000)
            self.view.load(QUrl(API + "/"))
        f5 = api_json(self.f5_url + "/health")
        if self.ready:
            self.status.setText("Приложение готово · F5 подключён" if f5 and f5.get("status") == "ok" else "Приложение готово · Silero и Edge")
        f5_done = f5 or self.f5_process is None or self.f5_process.state() == QProcess.ProcessState.NotRunning
        if self.ready and (f5_done or time.monotonic() - self.started > 60):
            self.timer.stop()

    def refresh_model_status(self):
        if self.gemma_download is not None:
            return
        catalog = api_json(self.ollama_url + "/api/tags", timeout=.6)
        models = catalog.get("models") if isinstance(catalog, dict) else None
        if not isinstance(models, list):
            self.download.hide()
            return
        installed = {item["name"].casefold() for item in models
                     if isinstance(item, dict) and isinstance(item.get("name"), str)}
        self.download.setVisible(bool(self.ollama) and not (installed & MODEL_NAMES))

    def download_gemma(self):
        answer = QMessageBox.question(self, TITLE, "Скачать Gemma 4 E4B? Потребуется интернет и около 6,6 ГБ места.")
        if answer != QMessageBox.StandardButton.Yes:
            return
        self.download.setEnabled(False)
        self.download.setText("Загружаю Gemma…")
        self.gemma_download = self.process("gemma-download", self.ollama, ["pull", MODEL], self.ollama_env())
        self.gemma_download.finished.connect(self.download_finished)

    def download_finished(self, code, _status):
        self.gemma_download = None
        self.download.setEnabled(True)
        if code:
            self.download.setText("Повторить загрузку Gemma")
            self.download.setEnabled(True)
            QMessageBox.warning(self, TITLE, "Gemma не загрузилась. Проверьте интернет и журнал gemma-download.log.")
        else:
            self.download.hide()
            self.view.reload()

    def closeEvent(self, event):
        for popup in self.popups[:]:
            popup.close()
        for process in reversed(self.children_to_stop):
            if process.state() != QProcess.ProcessState.NotRunning:
                process.terminate()
                if not process.waitForFinished(1200):
                    process.kill()
                    process.waitForFinished(750)
        super().closeEvent(event)


def main():
    app = QApplication(sys.argv)
    app.setApplicationName(TITLE)
    state = Path(QStandardPaths.writableLocation(QStandardPaths.StandardLocation.GenericDataLocation)) / "EmotionAvatar"
    state.mkdir(parents=True, exist_ok=True)
    lock = QLockFile(str(state / "desktop.lock"))
    if not lock.tryLock(0):
        QMessageBox.information(None, TITLE, "Приложение уже открыто.")
        return 0
    window = Window(state)
    window.show()
    try:
        window.start_services()
    except OSError as error:
        window.status.setText(f"Не удалось запустить локальный сервис: {error}")
    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
