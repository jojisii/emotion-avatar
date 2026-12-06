"""Сравнение ответов Qwen и Gemma в условиях обычного диалога проекта."""

from time import perf_counter

from text_generation import ChatRequest, chat_configuration, chat_events, chat_payload

CASES = (
    ("Неформальный русский", [("user", "Я устала после учёбы, хочу чуть-чуть поболтать.")]),
    ("Контекст диалога", [
        ("user", "Привет!"), ("assistant", "Привет! Как дела?"),
        ("user", "У меня хорошо, а у тебя как?"),
    ]),
    ("Свежие сведения", [("user", "Какие новости были сегодня? Ответь коротко.")]),
)


def compare(model):
    print(f"\n{model}", flush=True)
    for label, turns in CASES:
        data = ChatRequest(model=model, messages=[{"role": role, "content": text} for role, text in turns])
        started = perf_counter()
        first = None
        pieces = []
        for event in chat_events(chat_payload(data, stream=True)):
            if event["type"] == "error":
                print(f"{label}: {event['message']}", flush=True)
                break
            if event["type"] == "delta":
                if first is None and event["text"].strip():
                    first = perf_counter() - started
                pieces.append(event["text"])
            if event["type"] == "done" and first is not None:
                elapsed = perf_counter() - started
                print(f"{label} · первый текст {first:.1f} с · весь ответ {elapsed:.1f} с", flush=True)
                print("".join(pieces).strip(), flush=True)


def main():
    config = chat_configuration()
    if not config["online"]:
        raise SystemExit("Локальный Ollama не отвечает. Откройте приложение Ollama.")
    gemma = next((name for name in config["models"] if name.startswith("gemma4:e4b")), None)
    if "qwen2.5:3b" not in config["models"] or gemma is None:
        raise SystemExit("Для сравнения нужны qwen2.5:3b и gemma4:e4b. Проверьте ollama list.")
    print("Первый ответ каждой модели может включать загрузку весов.", flush=True)
    for model in ("qwen2.5:3b", gemma):
        compare(model)


if __name__ == "__main__":
    main()
