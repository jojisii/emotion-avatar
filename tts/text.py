import re
import textwrap
from num2words import num2words

REPLACEMENTS = [
    (r"\bт\.\s*д\.", "так далее"),
    (r"\bт\.\s*п\.", "тому подобное"),
    (r"\bт\.\s*е\.", "то есть"),
    (r"\bнапр\.", "например"),
    (r"№\s*", "номер "),
    (r"%", " процентов"),
    (r"₽", " рублей"),
    (r"€", " евро"),
    (r"\$", " долларов"),
]


# готовим текст к синтезу: убираем ссылки/эмодзи, расшифровываем числа и сокращения
def normalize_text(text):
    text = str(text)
    text = re.sub(r"https?://\S+|www\.\S+", " ", text)
    text = re.sub(r"[@#]\w+", " ", text)

    for pattern, replacement in REPLACEMENTS:
        text = re.sub(pattern, replacement, text, flags=re.IGNORECASE)

    # десятичные числа и отдельные целые
    text = re.sub(
        r"\d+[.,]\d+",
        lambda m: num2words(float(m.group().replace(",", ".")), lang="ru"),
        text,
    )
    text = re.sub(r"\d+", lambda m: num2words(int(m.group()), lang="ru"), text)

    # оставляем буквы, цифры, пробелы и полезную пунктуацию
    text = re.sub(r"[^\w\s.,!?;:—–\-()«»\"'…]", " ", text, flags=re.UNICODE)
    text = re.sub(r"\s+([.,!?;:])", r"\1", text)
    text = re.sub(r"([.,!?;:])(?=[^\s.,!?;:])", r"\1 ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


# делим длинный текст на куски по предложениям (для F5 и для аватара удобнее)
def chunk_text(text, max_chars=220):
    if max_chars < 1:
        raise ValueError("max_chars должен быть положительным")
    sentences = re.split(r"(?<=[.!?…])\s+", text.strip())
    chunks = []
    current = ""
    for sentence in sentences:
        # Одно предложение тоже может превышать лимит модели.
        for part in textwrap.wrap(sentence, width=max_chars, break_long_words=True, break_on_hyphens=False):
            if current and len(current) + len(part) + 1 > max_chars:
                chunks.append(current)
                current = part
            else:
                current = (current + " " + part).strip()
    if current:
        chunks.append(current)
    return chunks or [text.strip()]
