# Сборки и распространение

| Файл | Назначение | Источник |
|---|---|---|
| `Emotion-Avatar-Windows-x64.zip` | Готовое настольное приложение для Windows x64 | [Windows desktop app, запуск №5](https://github.com/jojisii/emotion-avatar/actions/runs/47694917030#artifacts) |
| `emotion-models.zip` | Веса классификатора для запуска из исходников и повторной сборки | [Релиз v1.0.0](https://github.com/jojisii/emotion-avatar/releases/tag/v1.0.0) |
| Архив исходников | Код, документация и исследовательские материалы | [Репозиторий](https://github.com/jojisii/emotion-avatar) |

Сборка Windows запускается из GitHub Actions с параметром `weights_tag`. Она проверяет запуск локального сервера и синтез через Silero и F5, затем публикует ZIP в разделе **Artifacts**. Для скачивания артефакта необходим вход в GitHub и доступ к репозиторию. У артефактов ограниченный срок хранения. Для долговременного доступа к выпущенной сборке подходит отдельное файловое хранилище. [Документация GitHub Actions](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts)

Локальные сборки находятся в `dist/`. Каталог, веса, база аккаунтов и образцы голоса исключены из Git. Команда `./venv/bin/python -m scripts.prepare_submission` создаёт отдельную папку с исходниками и ZIP с классификаторами. Готовый архив Windows и модельный архив распространяются отдельно. [Установка приложения](QUICKSTART.md)
