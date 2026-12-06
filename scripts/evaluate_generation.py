"""Collect comparable generation samples with timing and error information."""
import argparse
import csv
import time
from pathlib import Path

from text_generation import GenerationRequest, generate_text

CASES = [
    ("intro", "neutral", "Раздельный сбор отходов дома"),
    ("intro", "positive", "Первый день в университете"),
    ("intro", "dramatic", "Почему важно делать резервные копии"),
    ("intro", "neutral", "Доступность учебных материалов"),
    ("announcement", "neutral", "Встреча книжного клуба"),
    ("announcement", "positive", "Открытие студенческой выставки"),
    ("announcement", "dramatic", "Вечер детективных историй"),
    ("announcement", "positive", "Мастерская по созданию цифровых персонажей"),
    ("story", "neutral", "Старая фотография в библиотеке"),
    ("story", "positive", "Первая удачная репетиция"),
    ("story", "dramatic", "Свет в пустой аудитории"),
    ("story", "dramatic", "Записка на последней странице"),
]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New directory for CSV files")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    attempts = []
    for number, (genre, tone, topic) in enumerate(CASES, 1):
        started = time.perf_counter()
        try:
            result = generate_text(GenerationRequest(genre=genre, tone=tone, topic=topic))
            error = ""
        except (ValueError, RuntimeError) as exc:
            result = {}
            error = str(exc)
        attempts.append({
            "case": number, "topic": topic, "genre": genre, "tone": tone,
            "provider": result.get("provider", ""), "model": result.get("model", ""),
            "seconds": round(time.perf_counter() - started, 3),
            "length": len(result.get("text", "")), "text": result.get("text", ""), "error": error,
        })
    with (args.output / "attempts.csv").open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(attempts[0]))
        writer.writeheader()
        writer.writerows(attempts)
    print(f"{len(attempts)} attempts, {sum(bool(row['error']) for row in attempts)} errors")


if __name__ == "__main__":
    main()
