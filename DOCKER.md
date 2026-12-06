# Запуск в Docker

Контейнер включает FastAPI, модели распознавания эмоций и Silero. Для сборки необходимы Docker с Compose и подключение к интернету для базового образа и зависимостей. Веса классификатора загружаются из релиза либо берутся из локального `emotion-models.zip` в корне проекта.

## Веб-сервис

```bash
docker compose up --build
```

Сервис доступен на [127.0.0.1:8000](http://127.0.0.1:8000/). Переменная `APP_PORT` задаёт другой внешний порт. Состояние компонентов доступно по `/health`. Edge использует сетевое соединение, а F5 в контейнер не включён по умолчанию. Вариант поставки с F5 описан в [документации настольного приложения](DESKTOP.md).

## Диалог с локальной моделью

Профиль `chat` запускает Ollama и загружает Qwen 2.5 1.5B. После загрузки модели доступна страница [диалога](http://127.0.0.1:8000/chat). На Mac внутри контейнера Ollama работает на процессоре; кэш настольного Ollama хранится отдельно.

```bash
docker compose --profile chat up -d --build
docker compose --profile chat logs -f ollama-model
```

## Постоянные данные

| Том | Содержимое |
|---|---|
| `avatar-data` | Аккаунты, сохранённые чаты и голосовые образцы; путь к SQLite внутри контейнера – `/app/state/private/accounts.sqlite3` |
| `avatar-cache` | Кэш синтеза |
| `ollama-models` | Локальные языковые модели |

Остановка и обычный `docker compose down` сохраняют тома; `docker compose down -v` удаляет их.

## Образ для другой машины

Пример экспорта и импорта Linux-образа для архитектуры amd64. Для Apple Silicon соответствующий вариант – `linux/arm64`.

```bash
docker buildx build --platform linux/amd64 --load -t emotion-avatar:amd64 .
docker image save -o emotion-avatar-amd64.tar emotion-avatar:amd64
docker image load -i emotion-avatar-amd64.tar
docker run --rm -p 127.0.0.1:8000:8000 -v emotion-avatar-data:/app/state emotion-avatar:amd64
```

Образ приложения и тома пользователя распространяются отдельно. Для доступа к виджету с другого компьютера FastAPI размещается на сервере с HTTPS. [Встраивание и публичный адрес](EMBED.md#публичный-адрес)
