# Встраивание аватара

Скрипт добавляет на страницу кнопку и открывает панель аватара в iframe. Панель отправляет текст на сервер приложения и получает результат распознавания эмоции и аудио.

```html
<script src="https://avatar.example.com/widget.js" data-engine="silero"></script>
```

`avatar.example.com` обозначает адрес развёрнутого сервиса. При локальном запуске пример доступен по [127.0.0.1:8000/static/test_host.html](http://127.0.0.1:8000/static/test_host.html).

## Публичный адрес

Для работы на внешнем сайте FastAPI нужен постоянно работающий сервер с публичным HTTPS-адресом. GitHub Pages может публиковать страницу со вставкой; Python и модели работают на сервере приложения. Пример конфигурации для сайта `https://www.example.org`:

```bash
FRAME_ANCESTORS="'self' https://www.example.org" \
  ./venv/bin/python -m uvicorn emotion_api:app --host 127.0.0.1 --port 8000
```

Публичное соединение с локальным FastAPI может обслуживать обратный прокси Caddy:

```caddyfile
avatar.example.com {
  reverse_proxy 127.0.0.1:8000
}
```

Переменная `FRAME_ANCESTORS` ограничивает сайты, в которые можно встроить панель. При включённой Content Security Policy на внешней странице домен сервера аватара указывается в `script-src` и `frame-src`. Для прямых запросов к API со стороннего сайта его адрес указывается в `ALLOWED_ORIGINS`. В iframe запросы к API идут с адреса самого приложения.

## Параметры виджета

| Атрибут | Назначение |
|---|---|
| `data-avatar` | Персонаж; для 2D доступны `mika`, `yuki`, `haru` и `mimi` |
| `data-mode` | Тип персонажа, в том числе `3d` |
| `data-engine` | Движок: `silero`, `edge` или `f5` |
| `data-voice` | Идентификатор голоса движка |
| `data-position` | Расположение кнопки, `left` или `right` |
| `data-open` | Значение `true` открывает панель сразу |
| `data-theme` | `light` или `dark` |
| `data-text` | Начальный текст |
| `data-emotion` | Ручная эмоция озвучки, например `joy` |

Исходный текст поступает на сервер приложения. При выборе Edge текст также передаётся сетевому сервису синтеза. [Источники и лицензии](docs/SOURCES.md)

## Прямой iframe

```html
<iframe src="https://avatar.example.com/embed?avatar=yuki&engine=silero"
        width="380" height="640" style="border:0"
        allow="autoplay; clipboard-write" title="Эмоциональный аватар"></iframe>
```

Отдельный маршрут `/chat?embed=1` встраивает диалог с Ollama. Потоковый ответ использует `/chat/stream`; для посимвольного вывода в прокси отключается буферизация этого маршрута.

## Маршруты API

| Маршрут | Назначение |
|---|---|
| `POST /emotion` | Анализ эмоции текста |
| `POST /tts` | Озвучка с возвратом `audio_url` и временных отметок |
| `GET /config` | Каталог голосов и настройки |
| `GET /survey/summary` | Сводка ответов опроса |
