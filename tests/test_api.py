import json
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient


class APITests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import emotion_api
        cls.api = emotion_api
        cls.client = TestClient(emotion_api.app)

    def test_empty_input_is_not_certainly_neutral(self):
        for text in ['', '   ', 'https://example.com', '!!!']:
            response = self.client.post('/emotion', json={'text': text})
            self.assertIn(response.status_code, [400, 422])

    def test_all_demo_assets_are_served(self):
        for path in ['/', '/embed', '/compare', '/survey', '/gallery', '/widget.js']:
            self.assertEqual(self.client.get(path).status_code, 200, path)
        voices = ['edge_f', 'edge_m', 'silero']
        if 'data-f5-samples="true"' in self.client.get('/compare').text:
            voices.append('f5')
        for emotion in self.api.classes:
            for voice in voices:
                path = f'/static/audio/comparison/{voice}_{emotion}.wav'
                response = self.client.get(path)
                self.assertEqual(response.status_code, 200, path)
                self.assertEqual(response.content[:4], b'RIFF')

    def test_text_generation_starts_collapsed(self):
        response = self.client.get('/')
        self.assertIn('<details class="generator">', response.text)

    def test_live_route_loads_the_isolated_studio(self):
        redirect = self.client.get('/live', follow_redirects=False)
        self.assertEqual(redirect.status_code, 307)
        self.assertEqual(redirect.headers['location'], '/studio/live')
        studio = self.client.get('/studio/live')
        self.assertEqual(studio.status_code, 200)
        self.assertEqual(studio.headers['cache-control'], 'no-store')
        for asset in ['/static/css/live-studio.css', '/static/js/live.js']:
            self.assertIn(asset, studio.text)
            self.assertEqual(self.client.get(asset).status_code, 200)
        for path in ['/', '/chat', '/studio/live']:
            markup = self.client.get(path).text
            self.assertIn('/static/css/style.css?v=', markup)
            self.assertIn('class="mode-header"', markup)
            self.assertIn('/static/js/theme.js?v=workbench-1', markup)
        for control in ['previewMouth', 'micLevel', 'present', 'camera', 'lockPresenter',
                        'calibrationChoice', 'keepCalibration', 'resetCalibration',
                        'exampleEmotion', 'rememberExpression', 'streamWindow']:
            self.assertIn(f'id="{control}"', studio.text)

    def test_stream_window_renders_the_avatar_without_capture_permissions(self):
        output = self.client.get('/studio/output')
        self.assertEqual(output.status_code, 200)
        self.assertEqual(output.headers['permissions-policy'], 'camera=(), microphone=()')
        self.assertIn('id="avatar"', output.text)
        self.assertIn('data-no-theme-toggle', output.text)
        self.assertNotIn('<video', output.text)
        self.assertNotIn('id="mic"', output.text)
        for asset in ['/static/js/live-render.js', '/static/js/live-output.js',
                      '/static/js/live-camera.js', '/static/js/face-tracking.js']:
            self.assertEqual(self.client.get(asset).status_code, 200)

    def test_chat_stream_serves_deltas_and_validates_the_request(self):
        body = {'messages': [{'role': 'user', 'content': 'У меня хорошо. А у тебя как?'}]}
        events = [{'type': 'delta', 'text': 'Хорошо!'}, {'type': 'done', 'truncated': False}]
        with patch.object(self.api, 'chat_events', return_value=iter(events)) as stream:
            response = self.client.post('/chat/stream', json=body)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers['x-accel-buffering'], 'no')
        self.assertEqual([json.loads(line) for line in response.text.splitlines()], events)
        self.assertTrue(stream.call_args.args[0]['stream'])
        body['messages'][0]['role'] = 'assistant'
        self.assertEqual(self.client.post('/chat/stream', json=body).status_code, 400)

    def test_chat_stream_answers_current_time_without_ollama(self):
        body = {'messages': [{'role': 'user', 'content': 'сколько время?'}]}
        with patch('text_generation.datetime') as clock, patch('text_generation.open_ollama') as ollama:
            clock.now.return_value = datetime(2026, 11, 30, 1, 30)
            response = self.client.post('/chat/stream', json=body)
            ollama.assert_not_called()
        self.assertEqual(response.status_code, 200)
        self.assertEqual([json.loads(line) for line in response.text.splitlines()], [
            {'type': 'delta', 'text': 'Сейчас 01:30.'},
            {'type': 'done', 'truncated': False},
        ])

    def test_chat_stream_understands_colloquial_date_question(self):
        body = {'model': 'gemma4:e4b-it-q4_K_M', 'messages': [{'role': 'user', 'content': 'а дата кака'}]}
        with patch('text_generation.datetime') as clock, patch('text_generation.open_ollama') as ollama:
            clock.now.return_value = datetime(2026, 12, 4, 0, 5)
            response = self.client.post('/chat/stream', json=body)
            ollama.assert_not_called()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(json.loads(response.text.splitlines()[0])['text'], 'Сегодня пятница, 4 декабря 2026 года.')

    def test_neutral_report_is_not_read_as_a_hypothetical_negative_outcome(self):
        import numpy as np
        report = 'Я отправила отчёт, надеюсь на хороший результат, а если нет, то мне будет '
        for ending, raw in [('неприятно', 'sadness'), ('куда сложнее', 'anger')]:
            with self.subTest(ending=ending):
                full = [0.05] * len(self.api.classes)
                full[self.api.classes.index(raw)] = 0.75
                factual = [0.75, 0.05, 0.05, 0.05, 0.05, 0.05]
                with patch.object(self.api, 'probabilities', return_value=np.array([full, factual])) as classify:
                    result = self.client.post('/emotion', json={'text': report + ending}).json()
                self.assertEqual(result['raw_emotion'], raw)
                self.assertEqual(result['emotion'], 'no_emotion')
                self.assertEqual(result['decision_reason'], 'conditional_context')
                self.assertFalse(result['threshold_applied'])
                self.assertEqual(classify.call_args.args[2][1], 'Я отправила отчёт')

    def test_expressed_emotion_is_preserved_in_a_text_with_a_condition(self):
        for text, emotion in [
            ('Я в ярости! Я сдала работы, а если нет отметки, то мне будет плохо.', 'anger'),
            ('Мне грустно и одиноко. Если так будет дальше, мне станет ещё хуже.', 'sadness'),
        ]:
            with self.subTest(emotion=emotion):
                result = self.client.post('/emotion', json={'text': text}).json()
                self.assertEqual(result['emotion'], emotion)

    def test_chat_speech_passes_the_full_reply_to_synthesis(self):
        from tts.types import TTSResult
        text = 'Это длинный ответ для проверки озвучки. ' * 35 + 'Последнее предложение.'
        fake = TTSResult('/tmp/long-reply.wav', 'silero', 'no_emotion', 'baya', text, 1)
        body = {'text': text, 'engine': 'silero', 'voice': 'baya', 'emotion': 'no_emotion'}
        with patch.object(self.api, 'predict_emotion', return_value={'probabilities': {}}) as predict, \
             patch.object(self.api, 'synthesize', return_value=fake) as synth:
            response = self.client.post('/chat/speak', json=body)
            self.assertEqual(self.client.post('/speak', json=body).status_code, 422)
        self.assertEqual(response.status_code, 200)
        predict.assert_not_called()
        synth.assert_called_once()
        self.assertEqual(synth.call_args.args[0], text)

    def test_chat_speech_keeps_fear_only_when_the_story_stays_scary(self):
        from tts.types import TTSResult

        opening = (
            'Хорошо, слушай. Жил-был маленький светлячок, который очень боялся темноты, '
            'хотя сам был источником света. Однажды он заблудился в густом лесу и испугался '
            'огроменной тени вокруг. Он начал дрожать, но потом вдруг решил: я же свечу! '
            'И стал сиять изо всех сил. Его свет не просто осветил дорогу для него самого, '
            'а привлёк к нему других маленьких жучков и бабочек, которые тоже испугались тьмы. '
        )
        cases = [
            (opening + 'Вместе они стали маленькой светящейся компанией и нашли дорогу домой.',
             'no_emotion', 'story_resolution'),
            ('Жил-был маленький светлячок. Однажды он заблудился в лесу и увидел страшную тень. '
             'Он дрожал от страха и понял, что тень сейчас его схватит.', 'fear', None),
            ('Жил-был маленький светлячок. Однажды он заблудился в лесу. '
             'Он так и не нашёл дорогу домой, ему было страшно.', 'fear', None),
        ]
        fake = TTSResult('/tmp/story.wav', 'silero', 'no_emotion', 'baya', 'Сказка', 1)
        with patch.object(self.api, 'synthesize', return_value=fake) as synth:
            for text, emotion, reason in cases:
                with self.subTest(ending=text.rsplit('. ', 1)[-1]):
                    response = self.client.post('/chat/speak', json={'text': text, 'engine': 'silero'})
                    self.assertEqual(response.status_code, 200)
                    result = response.json()
                    self.assertEqual(result['emotion'], emotion)
                    self.assertEqual(result['detection']['decision_reason'], reason)
                    self.assertEqual(synth.call_args.kwargs['emotion'], emotion)

    def test_response_applies_loaded_weights_and_threshold(self):
        import numpy as np
        from research.inference import decide, adjusted_probabilities
        raw = np.array([.3, .4, .1, .1, .05, .05])
        weights = np.array([1, 2, 1, 1, 1, 1])
        with patch.object(self.api, 'probabilities', return_value=raw[None, :]), patch.object(self.api, 'CLASS_WEIGHTS', weights), patch.object(self.api, 'CONFIDENCE_THRESHOLD', .5):
            data = self.client.post('/emotion', json={'text': 'Проверка.'}).json()
        self.assertEqual(data['emotion'], self.api.classes[decide(raw[None,:], weights, .5)[0]])
        self.assertAlmostEqual(data['confidence'], adjusted_probabilities(raw, weights).max(), places=3)

    def test_broken_survey_rows_do_not_break_summary_or_duplicate_answers(self):
        body = dict(participant='test-participant', session_id='test-session', trial=0, text='Проверка.', emotion_true='joy', perceived='joy',
                    engine='silero', voice='baya', character='mika', mos_voice=4, mos_match=4, mos_avatar=4)
        with tempfile.TemporaryDirectory() as tmp, patch.object(self.api, 'SURVEY_FILE', Path(tmp) / 'survey.jsonl'):
            self.api.SURVEY_FILE.write_text('broken json\n{}\n')
            self.assertEqual(self.client.post('/survey/response', json=body).status_code, 200)
            again = self.client.post('/survey/response', json=body)
            self.assertTrue(again.json()['duplicate'])
            summary = self.client.get('/survey/summary')
            self.assertEqual(summary.status_code, 200)
            self.assertEqual(summary.json()['invalid_rows'], 2)
            self.assertEqual(summary.json()['responses'], 1)
            self.assertIsNone(summary.json()['by_engine']['silero']['voice_naturalness']['ci95'])

    def test_comparison_updates_retries_and_clear_do_not_double_count(self):
        body = dict(participant='compare-person', session_id='compare-session', revision=1, ratings={'f5:joy': 4}, comment='Проверка')
        with tempfile.TemporaryDirectory() as tmp, patch.object(self.api, 'COMPARE_FILE', Path(tmp) / 'comparison.jsonl'):
            self.assertEqual(self.client.post('/compare/response', json=body).status_code, 200)
            self.assertTrue(self.client.post('/compare/response', json=body).json()['duplicate'])
            body['revision'] = 2
            body['ratings']['f5:joy'] = 2
            self.assertEqual(self.client.post('/compare/response', json=body).status_code, 200)
            summary = self.client.get('/compare/summary').json()
            self.assertEqual(summary['ratings'], 1)
            self.assertEqual(summary['by_voice']['f5']['mean'], 2)
            conflict = {**body, 'ratings': {'f5:joy': 5}}
            self.assertEqual(self.client.post('/compare/response', json=conflict).status_code, 409)
            empty = {**body, 'revision': 3, 'ratings': {}}
            self.assertEqual(self.client.post('/compare/response', json=empty).status_code, 200)
            self.client.post('/compare/response', json={**body, 'revision': 0})
            self.assertEqual(self.client.get('/compare/summary').json()['ratings'], 0)

    def test_comparison_validation_and_broken_rows(self):
        body = dict(participant='compare-person', session_id='compare-session', revision=1, ratings={'f5:joy': 6})
        with tempfile.TemporaryDirectory() as tmp, patch.object(self.api, 'COMPARE_FILE', Path(tmp) / 'comparison.jsonl'):
            self.assertEqual(self.client.post('/compare/response', json=body).status_code, 400)
            self.assertEqual(self.client.post('/compare/response', json={**body, 'ratings': {'unknown:joy': 4}}).status_code, 400)
            self.api.COMPARE_FILE.write_text('broken json\n{}\n')
            self.client.post('/compare/response', json={**body, 'ratings': {'silero:sadness': 3}})
            summary = self.client.get('/compare/summary').json()
            self.assertEqual(summary['invalid_rows'], 2)
            self.assertEqual(summary['ratings'], 1)

    def test_explicit_emotion_is_forwarded_to_tts(self):
        from tts.types import TTSResult
        fake = TTSResult('/tmp/fake.wav', 'silero', 'anger', 'baya', 'Привет', 1)
        with patch.object(self.api, 'synthesize', return_value=fake) as synth:
            response = self.client.post('/tts', json={'text':'Привет', 'emotion':'anger', 'engine':'silero','voice':'baya'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(synth.call_args.kwargs['emotion'], 'anger')
        self.assertEqual(response.json()['emotion_source'], 'explicit')
        self.assertIsNone(response.json()['confidence'])
        self.assertIn(response.json()['detection']['emotion'], self.api.classes)
        self.assertEqual(set(response.json()['detection']['probabilities']), set(self.api.classes))


if __name__ == '__main__':
    unittest.main()
