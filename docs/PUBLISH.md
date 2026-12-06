# Как сдать проект через GitHub

Папка submission лежит внутри рабочей папки проекта. В ней есть папка emotion-avatar с кодом и отдельный файл emotion-models.zip с весами. Для GitHub нужна только папка emotion-avatar. Архив добавляется в выпуск, после того как код уже загружен.

## Загрузка кода

1. Установи [GitHub Desktop](https://desktop.github.com/) и войди в свой аккаунт. Открой Терминал в папке проекта и выполни команды.

```bash
cd submission/emotion-avatar
git init -b main
git status --short
```

2. В GitHub Desktop открой File → Add Local Repository и выбери папку submission/emotion-avatar. На вкладке Changes появятся файлы. Укажи в поле Summary название коммита, например «Курсовая работа», и нажми Commit to main.
3. Нажми Publish repository. Укажи имя, например emotion-avatar, и оставь Keep this code private, если работа предназначена только для преподавателя.
4. Открой репозиторий на сайте GitHub. Если он закрытый, зайди в Settings → Collaborators → Add people. Найди преподавателя по имени аккаунта или почте и отправь приглашение. Проверь, что у него есть доступ. [Инструкция GitHub по приглашениям](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/repository-access-and-collaboration/inviting-collaborators-to-a-personal-repository)

## Загрузка весов

1. На странице репозитория открой Releases → Create a new release.
2. Создай тег v1.0.0 на ветке main. Назови выпуск «Версия для проверки».
3. В поле для вложений добавь только emotion-models.zip из папки submission. Дождись загрузки и нажми Publish release. [Инструкция GitHub по выпускам](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)

Преподавателю отправь ссылку на репозиторий и ссылку на выпуск. README в репозитории содержит инструкции по запуску на macOS, Linux и Windows. Короткое сообщение может быть таким:

«Здравствуйте! Отправляю исходники курсовой работы и готовые веса классификатора. Инструкция по запуску находится на главной странице репозитория. Архив весов доступен в разделе Releases. Для проверки озвучки можно использовать Silero, а для диалога локальную Gemma.»
