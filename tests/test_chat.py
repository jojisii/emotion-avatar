import io
import json
import unittest
from contextlib import nullcontext
from datetime import datetime
from unittest.mock import patch
from zoneinfo import ZoneInfo

from text_generation import ChatRequest, GenerationRequest, chat_configuration, chat_events, chat_payload, chat_reply, clock_reply, generate_text


class ChatTests(unittest.TestCase):
    def test_calendar_and_combined_queries_use_clock_in_gemma_stream(self):
        cases = {
            "Подскажи, пожалуйста, какое сегодня число?": "Сегодня понедельник, 30 ноября 2026 года.",
            "Назови текущие дату и время по мск": "Сегодня понедельник, 30 ноября 2026 года. Сейчас 01:30 по московскому времени.",
            "Какой сегодня день недели?": "Сегодня понедельник, 30 ноября 2026 года.",
        }
        with patch("text_generation.datetime") as clock, patch("text_generation.open_ollama") as ollama:
            clock.now.return_value = datetime(2026, 11, 30, 1, 30)
            for question, expected in cases.items():
                with self.subTest(question=question):
                    data = ChatRequest(model="gemma4:e4b-it-q4_K_M", messages=[{"role": "user", "content": question}])
                    self.assertEqual(list(chat_events(chat_payload(data, stream=True)))[0]["text"], expected)
            ollama.assert_not_called()

    def test_local_time_questions_do_not_call_the_model(self):
        with patch("text_generation.datetime") as clock, patch("text_generation.ollama_request") as ollama:
            clock.now.return_value = datetime(2026, 11, 30, 1, 30)
            for question in ["сколько время?", "Сколько сейчас времени?", "А который час?", "Скажи, какое сейчас время?"]:
                with self.subTest(question=question):
                    data = ChatRequest(messages=[{"role": "user", "content": question}])
                    self.assertEqual(chat_reply(data)["text"], "Сейчас 01:30.")
            ollama.assert_not_called()
            clock.now.assert_called_with()

    def test_explicit_moscow_time_uses_the_moscow_timezone(self):
        with patch("text_generation.datetime") as clock:
            clock.now.return_value = datetime(2026, 11, 30, 1, 30)
            self.assertEqual(clock_reply("Который час в Москве?"), "Сейчас 01:30 по московскому времени.")
            clock.now.assert_called_once_with(ZoneInfo("Europe/Moscow"))

    def test_time_related_questions_about_duration_are_not_clock_queries(self):
        for question in ["Сколько времени займет запуск?", "Сколько часов?", "Расскажи про время в Москве."]:
            with self.subTest(question=question):
                self.assertIsNone(clock_reply(question))

    def test_web_draft_uses_installed_model_and_passes_custom_details(self):
        model = "gemma4:e4b-it-q4_K_M"
        data = GenerationRequest(topic="Пустая аудитория", genre="monologue", tone="ironic",
                                 details="От лица старосты", previous="Аудитория была пустой.")
        with patch.dict("os.environ", {"OLLAMA_MODEL": ""}), \
             patch("text_generation.chat_configuration", return_value={"models": [model]}), \
             patch("text_generation.ollama_request", return_value={"response": "В аудитории опять никого."}) as ollama:
            result = generate_text(data, use_installed=True)
        self.assertEqual(result["model"], model)
        endpoint, payload = ollama.call_args.args
        self.assertEqual(endpoint, "generate")
        self.assertFalse(payload["think"])
        for fragment in ("старосты", data.previous, "Личный монолог", "мягкой иронией"):
            self.assertIn(fragment, payload["prompt"])

    def test_reply_uses_follow_up_and_keeps_conversation(self):
        request = ChatRequest(model="qwen2.5:3b", messages=[
            {"role": "user", "content": "Привет!"},
            {"role": "assistant", "content": "Привет! Как дела?"},
            {"role": "user", "content": "Хорошо, а у тебя как?"},
        ])
        with patch("text_generation.ollama_request", return_value={"message": {"content": "У меня тоже хорошо!"}}) as send:
            result = chat_reply(request)
        self.assertEqual(result["text"], "У меня тоже хорошо!")
        payload = send.call_args.args[1]
        self.assertEqual([message["role"] for message in payload["messages"]], ["system", "user", "assistant", "user"])
        self.assertEqual(payload["messages"][-1]["content"], "Хорошо, а у тебя как?")
        self.assertEqual(payload["options"]["num_predict"], 192)
        self.assertGreater(payload["options"]["repeat_penalty"], 1)

    def test_long_user_message_is_preserved_and_compact_model_is_selectable(self):
        message = "Вопрос о проекте. " * 100
        data = ChatRequest(model="qwen2.5:1.5b", messages=[{"role": "user", "content": message}])
        payload = chat_payload(data, stream=True)
        self.assertEqual(payload["messages"][-1]["content"], message)
        self.assertEqual(payload["model"], "qwen2.5:1.5b")
        self.assertEqual(payload["options"]["num_predict"], 900)
        self.assertTrue(payload["stream"])

    def test_continuation_uses_the_detailed_budget_and_previous_reply(self):
        for continuation in ["продолжи", "Дальше", "Продолжи с места, где остановился."]:
            with self.subTest(continuation=continuation):
                data = ChatRequest(messages=[
                    {"role": "user", "content": "Что почитать?"},
                    {"role": "assistant", "content": "Если нравится фантастика, стоит задум"},
                    {"role": "user", "content": continuation},
                ])
                payload = chat_payload(data, stream=True)
                self.assertEqual(payload["options"]["num_predict"], 900)
                self.assertEqual(payload["messages"][-2]["content"], data.messages[-2].content)

    def test_continuation_keeps_the_tail_of_an_oversized_previous_turn(self):
        previous_reply = "Ответ. " * 800 + "Остановились на третьем пункте."
        data = ChatRequest(messages=[
            {"role": "user", "content": "Вопрос. " * 700},
            {"role": "assistant", "content": previous_reply},
            {"role": "user", "content": "Продолжи"},
        ])
        messages = chat_payload(data, stream=True)["messages"]
        self.assertEqual([message["role"] for message in messages], ["system", "user", "assistant", "user"])
        self.assertTrue(messages[-2]["content"].endswith("Остановились на третьем пункте."))
        self.assertLessEqual(sum(len(message["content"]) for message in messages[1:]), 8500)

    def test_configuration_only_lists_installed_supported_models(self):
        data = {"models": [{"name": "qwen2.5:1.5b"}, {"name": "embedding-model"}]}
        with patch.dict("os.environ", {"OLLAMA_CHAT_MODEL": "", "OLLAMA_MODEL": ""}), patch(
            "text_generation.open_ollama", return_value=nullcontext(io.BytesIO(json.dumps(data).encode()))
        ):
            config = chat_configuration()
        self.assertEqual(config, {"model": "qwen2.5:1.5b", "models": ["qwen2.5:1.5b"], "online": True})

    def test_installed_gemma_is_default_with_qwen_available(self):
        gemma = "gemma4:e4b-it-q4_K_M"
        data = {"models": [{"name": gemma.lower()}, {"name": "qwen2.5:3b"}]}
        with patch.dict("os.environ", {"OLLAMA_CHAT_MODEL": "", "OLLAMA_MODEL": ""}), patch(
            "text_generation.open_ollama", return_value=nullcontext(io.BytesIO(json.dumps(data).encode()))
        ):
            config = chat_configuration()
        self.assertEqual(config["model"], gemma)
        self.assertEqual(config["models"], [gemma, "qwen2.5:3b"])
        messages = [{"role": "user", "content": "Ответь на русском"}]
        self.assertFalse(chat_payload(ChatRequest(model=gemma, messages=messages), stream=True)["think"])
        self.assertNotIn("think", chat_payload(ChatRequest(model="qwen2.5:3b", messages=messages), stream=True))

    def test_api_default_uses_qwen_if_only_qwen_is_installed(self):
        messages = [{"role": "user", "content": "Ответь на русском"}]
        tags = {"models": [{"name": "qwen2.5:3b"}]}
        with patch("text_generation.open_ollama", return_value=nullcontext(io.BytesIO(json.dumps(tags).encode()))):
            self.assertEqual(chat_payload(ChatRequest(messages=messages), stream=True)["model"], "qwen2.5:3b")

    def test_stream_releases_incremental_chunks_and_completion(self):
        chunks = [
            b'{"message":{"content":"First"},"done":false}\n',
            b'{"message":{"content":" second"},"done":false}\n',
            b'{"done":true,"done_reason":"stop"}\n',
        ]
        payload = chat_payload(ChatRequest(messages=[{"role": "user", "content": "Привет"}]), stream=True)
        with patch("text_generation.open_ollama", return_value=nullcontext(chunks)):
            self.assertEqual(list(chat_events(payload)), [
                {"type": "delta", "text": "First"},
                {"type": "delta", "text": " second"},
                {"type": "done", "truncated": False},
            ])

    def test_terminated_stream_is_not_reported_as_success(self):
        chunks = [b'{"message":{"content":"First"},"done":false}\n']
        payload = chat_payload(ChatRequest(messages=[{"role": "user", "content": "Привет"}]), stream=True)
        with patch("text_generation.open_ollama", return_value=nullcontext(chunks)):
            self.assertEqual(list(chat_events(payload))[-1]["type"], "error")
