#!/bin/bash
set -e
cd "$(dirname "$0")"

if [ ! -x ./venv/bin/python ]; then
  echo "Сначала создайте окружение Python и установите зависимости по инструкции README.md."
  exit 1
fi
for model in base tiny; do
  if [ ! -f "artifacts/models/$model/model.safetensors" ]; then
    echo "Не найдены веса классификатора. Распакуйте emotion-models.zip в папку проекта по инструкции README.md."
    exit 1
  fi
done

APP_PORT="${APP_PORT:-8000}"
if ! [[ "$APP_PORT" =~ ^[1-9][0-9]{0,4}$ ]] || [ "$APP_PORT" -gt 65535 ]; then
  echo "Укажи APP_PORT числом от 1 до 65535."
  exit 1
fi
if command -v lsof >/dev/null 2>&1 && lsof -nP -iTCP:"$APP_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Порт $APP_PORT уже занят. Останови прежний запуск или задай другой APP_PORT."
  exit 1
fi
BASE_URL="http://127.0.0.1:$APP_PORT"
echo "Папка проекта: $PWD"

API_PID=""
F5_PID=""
OLLAMA_PID=""

cleanup() {
  if [ -n "$OLLAMA_PID" ]; then
    kill "$OLLAMA_PID" 2>/dev/null || true
  fi
  if [ -n "$F5_PID" ]; then
    kill "$F5_PID" 2>/dev/null || true
  fi
  if [ -n "$API_PID" ]; then
    kill "$API_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

if command -v ollama >/dev/null 2>&1 && ! curl --noproxy '*' -fsS --max-time 1 http://127.0.0.1:11434/api/tags >/dev/null; then
  echo "Запускаю локальный Ollama для диалога..."
  OLLAMA_HOST=127.0.0.1:11434 ollama serve &
  OLLAMA_PID=$!
fi

echo "Запускаю основной API на $BASE_URL ..."
./venv/bin/python -m uvicorn emotion_api:app --host 127.0.0.1 --port "$APP_PORT" &
API_PID=$!

if [ "${ENABLE_F5:-1}" = "0" ]; then
  echo "F5 отключён для этого запуска. Доступны Edge TTS и Silero."
elif [ -x "venv_tts/bin/python" ] && [ -f "refs/wav/no_emotion.wav" ] && [ -f "models/f5_russian/model_last_inference.safetensors" ]; then
  echo "Запускаю F5-TTS на http://127.0.0.1:8001 ..."
  ./venv_tts/bin/python -m uvicorn tts_service.f5_app:app --host 127.0.0.1 --port 8001 &
  F5_PID=$!
else
  echo "F5: нет окружения, весов или референсов; доступны Edge TTS и Silero."
  echo "Запиши refs/raw/*.m4a и запусти ./venv/bin/python scripts/prepare_refs.py"
fi

echo
echo "Демо:      ${BASE_URL}/"
echo "Диалог:    ${BASE_URL}/chat"
echo "Микрофон:  ${BASE_URL}/studio/live"
echo "Виджет:    ${BASE_URL}/static/test_host.html"
echo "Остановка: Ctrl+C"
echo

wait "$API_PID"
