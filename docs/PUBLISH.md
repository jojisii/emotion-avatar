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

## Как обновить существующий репозиторий

Эти команды предназначены для рабочей папки проекта, у которой уже настроен origin. Войди в GitHub в приложении GitHub Desktop или авторизуйся в Терминале обычным способом. Сначала проверь ветку и список файлов.

```bash
cd "/Users/mac/Desktop/deepseek/курсач/emotion_avatar2"
git remote -v
git branch --show-current
git status --short --untracked-files=all
```

Если показана ветка main и адрес твоего репозитория, добавь изменения, проверь их, создай коммит и отправь его.

```bash
git add -A -- . ':!coursework' ':!output/pdf'
git diff --cached --name-status
git commit -m "Update desktop app and add Windows build"
git push origin main
```

В списке должен быть файл .github/workflows/windows-desktop.yml. Локальная база аккаунтов, голосовые записи, виртуальные окружения и сборки из dist исключены правилами Git. Эти команды оставляют черновик курсовой и PDF локально.

Открой вкладку [Actions в репозитории](https://github.com/jojisii/emotion-avatar/actions). Она находится в верхней строке рядом с Code и Pull requests. В узком окне вкладка может быть в меню с тремя точками. Слева выбери Windows desktop app, нажми Run workflow, введи тег выпуска с emotion-models.zip и запусти задание. В удачном запуске скачай ZIP Emotion-Avatar-Windows-x64 из Artifacts. После распаковки открой Emotion Avatar.exe на Windows. Если workflow не показан, проверь вкладку Code на основной ветке и наличие файла .github/workflows/windows-desktop.yml. [Справка GitHub Actions](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)
