"""Генерация коротких русских сценариев для озвучки."""
import json
import os
import re
import urllib.error
import urllib.request
from contextlib import contextmanager
from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, Field

FORMATS = {
    "intro": ("Начни выступление с образа, наблюдения или вопроса по теме. Покажи, что слушатель узнает.",
              "Сегодня я хочу поговорить на тему «{topic}». Начнём с простого вопроса: что нам уже известно об этом? А затем обсудим, какие идеи можно применить на практике."),
    "announcement": ("Анонс для слушателей. Назови повод, объясни, кому и чем он интересен, заверши приглашением.",
                     "Внимание! Тема нашей встречи — «{topic}». Приходите, чтобы обсудить эту тему, задать вопросы и поделиться своими идеями."),
    "story": ("Мини-история. Открой конкретной сценой, дай герою маленькую цель и закончи поступком или открытием.",
              "Утром Лена открыла тетрадь и написала: «{topic}». Она собиралась закрыть её и уйти, но заметила на соседней странице записку. «Начни с вопроса, который боишься задать», — прочитала она и улыбнулась."),
    "dialogue": ("Диалог из двух–четырёх коротких реплик, без имён перед репликами. Пусть у собеседников будут разные взгляды.",
                 "— У меня есть новая тема: «{topic}».\n— Тогда начни с того, что тебя в ней удивило.\n— Я думала, что знаю ответ, пока не попробовала объяснить его вслух."),
    "monologue": ("Личный монолог от первого лица. Начни с мысли или решения, которое герой пытается принять.",
                   "Когда я думаю о теме «{topic}», вспоминаю, сколько времени тратил на поиски правильного ответа. Теперь мне интереснее понять, с какого шага я сам начал бы сегодня."),
    "review": ("Короткий отзыв с конкретным впечатлением, плюсом и оговоркой. Не выдумывай личный опыт или свойства реального продукта.",
               "В теме «{topic}» мне больше всего нравится возможность обсудить разные точки зрения. Мне хотелось бы увидеть больше конкретных примеров: по ним проще понять, согласен ли я с выводами."),
    "explainer": ("Простое объяснение для новичка. Дай короткий ответ и одну понятную аналогию или пример по теме.",
                  "Разберём тему «{topic}» простыми словами. Начнём с одного знакомого примера, а затем проверим, можно ли применить ту же логику к другой ситуации."),
    "letter": ("Личное письмо, которое можно зачитать. Обратись к читателю и скажи, зачем пишешь, без цифровых подписей.",
               "Привет! Захотелось написать тебе о теме «{topic}». Мне интересно, как бы ты на это посмотрела. Когда увидимся, расскажу, какая мысль осталась со мной после нашего разговора."),
}
TONES = {
    "neutral": ("Спокойно и понятно, без пафоса и восклицаний.", ""),
    "positive": ("Воодушевлённо. Найди конкретную причину для радости в самой теме.", "Как здорово, что у нас есть повод об этом поговорить! "),
    "dramatic": ("Напряжённо. Создай ожидание короткими фразами и одной выразительной деталью.", "Постойте… Здесь есть деталь, которую легко упустить. "),
    "humorous": ("С лёгким юмором по теме. Один неожиданный поворот или шутка лучше общих восторгов.", "Кажется, я всё продумала. Осталось только предупредить реальность. "),
    "tender": ("Тепло и бережно, как в разговоре с близким человеком.", "Давай поговорим об этом без спешки. "),
    "nostalgic": ("Ностальгически. Воспоминание передай через звук, предмет или привычку.", "Иногда всё возвращается с одного знакомого звука. "),
    "ironic": ("С мягкой иронией, через разницу между ожиданием и происходящим, без оскорблений.", "На бумаге всё выглядело очень убедительно. "),
    "formal": ("Официально и лаконично. Чёткие формулировки и ясная цель, без канцелярских оборотов.", "Предлагаю сосредоточиться на сути вопроса. "),
}
MAX_GENERATED_LENGTH = 500
MAX_CHAT_LENGTH = 6000
GEMMA_MODELS = ("gemma4:e4b-it-q4_K_M", "gemma4:e4b")
LOCAL_CHAT_MODELS = (*GEMMA_MODELS, "qwen2.5:3b", "qwen2.5:1.5b")
TIME_QUESTION = re.compile(
    r"(?:сколько (?:сейчас )?(?:время|времени)|сколько сейчас часов|"
    r"времени сколько|который (?:сейчас )?час|какое (?:сейчас )?время|(?:точное |текущее )?время|что на часах)"
    r"(?: сейчас)?"
)
DATE_QUESTION = re.compile(
    r"(?:какое (?:сегодня |сейчас )?число|кака(?:я)? (?:сегодня |сейчас )?дата|"
    r"дата (?:сегодня |сейчас )?кака(?:я)?|число (?:сегодня |сейчас )?какое|"
    r"какой (?:сегодня |сейчас )?(?:день(?: недели)?|месяц|год)|"
    r"что (?:сегодня )?за день|дата|дату|сегодняшняя дата|сегодняшнюю дату|текущая дата|текущую дату)"
    r"(?: сегодня| сейчас)?"
)
CLOCK_PREFIX = re.compile(
    r"^(?:привет |а |ну |пожалуйста |скажи(?:те)? |подскажи(?:те)? |назови(?:те)? |"
    r"сообщи(?:те)? |ты знаешь |сегодня |сейчас )+"
)
MOSCOW_SUFFIX = re.compile(r" (?:в москве|по московскому времени|по мск)$")
MONTHS_RU = "января февраля марта апреля мая июня июля августа сентября октября ноября декабря".split()
WEEKDAYS_RU = "понедельник вторник среда четверг пятница суббота воскресенье".split()


class GenerationRequest(BaseModel):
    topic: str = Field(min_length=2, max_length=120)
    genre: Literal["intro", "announcement", "story", "dialogue", "monologue", "review", "explainer", "letter"] = "intro"
    tone: Literal["neutral", "positive", "dramatic", "humorous", "tender", "nostalgic", "ironic", "formal"] = "neutral"
    details: str = Field(default="", max_length=240)
    previous: str = Field(default="", max_length=MAX_GENERATED_LENGTH)


def generate_text(data: GenerationRequest, *, use_installed=False):
    topic = " ".join(data.topic.split())
    if len(topic) < 2 or not any(char.isalnum() for char in topic):
        raise ValueError("Укажите тему текста словами")
    genre, template = FORMATS[data.genre]
    tone, prefix = TONES[data.tone]
    model = os.getenv("OLLAMA_MODEL", "").strip()
    if not model and use_installed:
        installed = chat_configuration()["models"]
        model = installed[0] if installed else ""
    if model == "template":
        model = ""
    if not model:
        return {"text": prefix + template.format(topic=topic), "provider": "template"}

    prompt = f"Тема: {topic}\nЖанр: {genre}\nТон: {tone}"
    if data.details.strip():
        prompt += f"\nПожелания автора к черновику: {data.details.strip()}"
    if data.previous.strip():
        prompt += f"\nПредыдущий вариант, который нужно заменить другим по композиции и формулировкам:\n{data.previous.strip()}"

    result = ollama_request("generate", {
        "model": model,
        "system": (
            "Ты пишешь короткий русский текст, который будет читать цифровой персонаж. "
            "Верни только черновик, примерно 250–400 символов, максимум 500. Закончи мысль. "
            "Начни с детали, которая относится именно к этой теме, без пересказа задания и клише "
            "вроде «сегодня мы поговорим» или «в современном мире». Избегай заголовков, Markdown и эмодзи. "
            "Для вымысла придумай конкретный образ. Для реальных событий не выдумывай даты, цены и факты."
        ),
        "prompt": prompt,
        "stream": False,
        "keep_alive": "20m",
        "options": {"num_predict": 280, "temperature": .85, "top_p": .92},
        **({"think": False} if model in GEMMA_MODELS else {}),
    })
    raw = result.get("response") if isinstance(result, dict) else None
    if not isinstance(raw, str) or not raw.strip():
        raise RuntimeError("Модель вернула пустой текст. Повторите генерацию.")
    generated = raw.strip()
    if len(generated) > MAX_GENERATED_LENGTH or result.get("done_reason") == "length":
        opening = generated[:MAX_GENERATED_LENGTH]
        endings = list(re.finditer(r"[.!?…]+[»”\"]?(?:\s|$)", opening))
        if not endings or endings[-1].end() < 100:
            raise RuntimeError("Модель не закончила короткий черновик. Уточните тему или попробуйте ещё раз.")
        generated = opening[:endings[-1].end()].rstrip()
    return {"text": generated, "provider": "ollama", "model": model}


@contextmanager
def open_ollama(endpoint, payload=None, *, timeout=None):
    if timeout is None:
        # Первый ответ Gemma включает загрузку более тяжёлых весов.
        timeout = 120 if payload and payload.get("model") in GEMMA_MODELS else 45
    base_url = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
    request = urllib.request.Request(
        f"{base_url}/api/{endpoint}",
        data=None if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            yield response
    except urllib.error.HTTPError as error:
        with error:
            code = error.code
        if code == 404 and payload and payload.get("model"):
            raise RuntimeError(f'Модель {payload["model"]} не загружена. Проверьте ollama list.') from error
        raise RuntimeError(f"Ollama вернул ошибку HTTP {code}. Проверьте окно запуска.") from error
    except TimeoutError as error:
        raise RuntimeError("Ollama слишком долго не присылает ответ. Попробуйте ещё раз.") from error
    except OSError as error:
        raise RuntimeError("Ollama не ответил. Проверьте, что локальный сервер Ollama запущен.") from error


def ollama_request(endpoint, payload):
    with open_ollama(endpoint, payload) as response:
        try:
            result = json.load(response)
        except ValueError as error:
            raise RuntimeError("Ollama вернул некорректный ответ.") from error
    if not isinstance(result, dict):
        raise RuntimeError("Ollama вернул некорректный ответ.")
    return result


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=MAX_CHAT_LENGTH)


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=9)
    model: str | None = Field(default=None, max_length=120)


def default_chat_model():
    return os.getenv("OLLAMA_CHAT_MODEL", "").strip() or LOCAL_CHAT_MODELS[0]


def chat_configuration():
    default = default_chat_model()
    supported = list(dict.fromkeys([default, *LOCAL_CHAT_MODELS]))
    try:
        with open_ollama("tags", timeout=2) as response:
            result = json.load(response)
        entries = result.get("models") if isinstance(result, dict) else None
        if not isinstance(entries, list):
            raise ValueError("Ollama вернул некорректный список моделей.")
        installed = {
            item["name"].casefold() for item in entries
            if isinstance(item, dict) and isinstance(item.get("name"), str)
        }
        models = [name for name in supported if name.casefold() in installed]
        # Каталог уже отсортирован с настроенной моделью на первом месте.
        return {"model": models[0] if models else default, "models": models, "online": True}
    except (RuntimeError, ValueError):
        return {"model": default, "models": [], "online": False}


def chat_payload(data: ChatRequest, *, stream):
    last = data.messages[-1]
    if last.role != "user" or not last.content.strip():
        raise ValueError("Введите сообщение для персонажа.")
    model = data.model or default_chat_model()
    if not data.model and not clock_question(last.content):
        model = chat_configuration()["model"]
    if model not in {*LOCAL_CHAT_MODELS, default_chat_model()}:
        raise ValueError("Выберите локальную модель из списка в чате.")

    history = [last.model_dump()]
    # Сохраняем последние пары реплик и оставляем место для текущего вопроса.
    remaining = 8500 - len(last.content)
    for i in range(len(data.messages) - 3, -1, -2):
        pair = data.messages[i:i + 2]
        if [item.role for item in pair] != ["user", "assistant"]:
            break
        size = sum(len(item.content) for item in pair)
        if size > remaining:
            if len(history) == 1:
                previous_question, previous_reply = (item.model_dump() for item in pair)
                reply_length = min(len(previous_reply["content"]), remaining * 2 // 3)
                previous_question["content"] = previous_question["content"][:remaining - reply_length]
                previous_reply["content"] = previous_reply["content"][-reply_length:]
                history[0:0] = [previous_question, previous_reply]
            break
        history[0:0] = [item.model_dump() for item in pair]
        remaining -= size

    detailed = len(last.content) > 240 or bool(re.search(
        r"подроб|пошагов|объясни|расскажи|напиши|перечисли|продолж|допиши|дополни|\bдальше\b|\bсписок\b",
        last.content, re.I,
    ))
    system = (
        "Разговаривай по-русски на ты, тепло и по делу, как знакомый в обычной переписке. "
        "Реагируй на последнюю реплику с учётом предыдущих. "
        "Если просят пояснить твою фразу, поясни её и сохрани тему. "
        "На просьбу продолжить допиши предыдущий ответ с места обрыва, без нового вступления. "
        "Если собеседник отвечает, что у него всё хорошо, и спрашивает «а у тебя?», "
        "ответь на встречный вопрос. Не спрашивай снова, как у него дела. "
        "Не повторяй своё приветствие, вопрос или ответ из предыдущих реплик. "
        "Не задавай вопрос в конце каждой реплики. "
        "В короткой беседе достаточно одного или двух предложений. На содержательные вопросы отвечай по существу. "
        "Если точное текущее время недоступно, скажи об этом прямо. "
        "У тебя нет доступа к интернету и актуальной ленте новостей. Не утверждай, что ты читала обзоры, "
        "искала материалы или проверяла события. Если спрашивают о свежих новостях, кратко объясни, "
        "что можешь обсудить новости по тексту, который пришлёт собеседник. "
        "Не выдумывай факты и ссылки."
    )
    # Вопросы вроде «Можешь указать текущую дату в ответе?» остаются в диалоге.
    if not clock_question(last.content) and re.search(
        r"(?:сегодня|текущ\w+|сейчас)[^.!?\n]{0,40}\b(?:дат\w*|врем\w*|число|час|день недели|год)\b",
        last.content, re.I,
    ):
        zone = ZoneInfo("Europe/Moscow") if MOSCOW_SUFFIX.search(last.content.casefold().rstrip(".!? ")) else None
        now = datetime.now(zone).astimezone() if zone is None else datetime.now(zone)
        system += f" По часам сервера сегодня {russian_date(now)}, время {now:%H:%M %z}. Сегодняшнюю дату бери отсюда."
    return {
        "model": model, "stream": stream, "keep_alive": "20m",
        "messages": [{"role": "system", "content": system}, *history],
        "options": {"num_predict": 900 if detailed else 192, "num_ctx": 4096,
                    "repeat_penalty": 1.16, "temperature": 0.65},
        **({"think": False} if model in GEMMA_MODELS else {}),
    }


def reply_content(result):
    message = result.get("message")
    content = message.get("content") if isinstance(message, dict) else ""
    return content if isinstance(content, str) else ""


def clock_question(message):
    query = " ".join(re.sub(r"[?!,.:]+", " ", message.casefold()).split())
    query = CLOCK_PREFIX.sub("", query.removesuffix(" пожалуйста")).removeprefix("текущие ")
    moscow = bool(MOSCOW_SUFFIX.search(query))
    query = MOSCOW_SUFFIX.sub("", query)
    parts = [CLOCK_PREFIX.sub("", part) for part in re.split(r"\s+(?:и|а)\s+", query)]
    time_parts = sum(bool(TIME_QUESTION.fullmatch(part)) for part in parts)
    date_parts = sum(bool(DATE_QUESTION.fullmatch(part)) for part in parts)
    if time_parts + date_parts == len(parts):
        return bool(date_parts), bool(time_parts), moscow
    return None


def russian_date(now):
    return f"{WEEKDAYS_RU[now.weekday()]}, {now.day} {MONTHS_RU[now.month - 1]} {now.year} года"


def clock_reply(message):
    question = clock_question(message)
    if question is None:
        return None
    wants_date, wants_time, moscow = question
    now = datetime.now(ZoneInfo("Europe/Moscow")) if moscow else datetime.now()
    location = " по московскому времени" if moscow else ""
    if wants_date and wants_time:
        return f"Сегодня {russian_date(now)}. Сейчас {now:%H:%M}{location}."
    if wants_date:
        return f"Сегодня {russian_date(now)}{location}."
    return f"Сейчас {now:%H:%M}{location}."


def chat_reply(data: ChatRequest):
    payload = chat_payload(data, stream=False)
    if (reply := clock_reply(data.messages[-1].content)) is not None:
        return {"text": reply, "model": payload["model"], "provider": "clock", "truncated": False}
    result = ollama_request("chat", payload)
    reply = reply_content(result).strip()
    if not reply:
        raise RuntimeError("Модель вернула пустой ответ.")
    return {"text": reply[:MAX_CHAT_LENGTH], "model": payload["model"], "provider": "ollama",
            "truncated": result.get("done_reason") == "length" or len(reply) > MAX_CHAT_LENGTH}


def chat_events(payload):
    if (reply := clock_reply(payload["messages"][-1]["content"])) is not None:
        yield {"type": "delta", "text": reply}
        yield {"type": "done", "truncated": False}
        return
    length = 0
    has_text = False
    try:
        with open_ollama("chat", payload) as response:
            for line in response:
                if not line.strip():
                    continue
                result = json.loads(line)
                if not isinstance(result, dict) or result.get("error"):
                    raise RuntimeError("Ollama остановил генерацию. Проверьте окно запуска и повторите.")
                piece = reply_content(result)
                if piece:
                    has_text = has_text or bool(piece.strip())
                    remaining = MAX_CHAT_LENGTH - length
                    yield {"type": "delta", "text": piece[:remaining]}
                    length += len(piece[:remaining])
                    if length >= MAX_CHAT_LENGTH:
                        yield {"type": "done", "truncated": True}
                        return
                if result.get("done"):
                    if not has_text:
                        raise RuntimeError("Модель вернула пустой ответ.")
                    yield {"type": "done", "truncated": result.get("done_reason") == "length"}
                    return
        raise RuntimeError("Ollama прервал ответ до его завершения.")
    except ValueError:
        yield {"type": "error", "message": "Ollama вернул некорректный ответ."}
    except RuntimeError as error:
        yield {"type": "error", "message": str(error)}
