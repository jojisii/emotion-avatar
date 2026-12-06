import asyncio
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

import numpy as np
import torch

from tts.types import TTSResult
from tts_service.f5_compat import duration_adapter


class SynthesisTests(unittest.TestCase):
    def test_edge_deadline_discards_incomplete_audio(self):
        from tts.edge_provider import synthesize_edge_sync

        class SlowEdge:
            async def stream(self):
                yield {'type': 'audio', 'data': b'partial'}
                await asyncio.sleep(10)

        with tempfile.TemporaryDirectory() as tmp, patch('tts.edge_provider.edge_tts.Communicate', return_value=SlowEdge()) as edge:
            out = Path(tmp) / 'speech.mp3'
            started = time.monotonic()
            with self.assertRaisesRegex(RuntimeError, 'не завершил озвучку'):
                synthesize_edge_sync('Проверка', out_path=out, timeout=.03)
            self.assertLess(time.monotonic() - started, 1)
            edge.assert_called_once()
            self.assertEqual(list(Path(tmp).iterdir()), [])

    def test_dmitry_falls_back_to_aidar_and_briefly_skips_edge(self):
        import tts.service as service

        def generate(text, emotion, voice, path):
            path.write_bytes(b'audio')
            return TTSResult(str(path), 'silero', emotion, voice, text, 1.)

        with tempfile.TemporaryDirectory() as tmp, patch.object(service, 'CACHE_DIR', Path(tmp)), \
             patch.object(service, '_edge_retry_after', {}), \
             patch.object(service, 'monotonic', return_value=10) as clock, \
             patch.object(service, 'synthesize_edge_sync', side_effect=RuntimeError('offline')) as edge, \
             patch.object(service, 'synthesize_silero', side_effect=generate):
            first = service.synthesize('Первая фраза', engine='edge', voice='male')
            second = service.synthesize('Вторая фраза', engine='edge', voice='ru-RU-DmitryNeural')
            edge.assert_called_once()
            self.assertEqual([(result.voice, result.fallback) for result in (first, second)],
                             [('aidar', 'edge→silero'), ('aidar', 'edge→silero')])
            with self.assertRaisesRegex(RuntimeError, 'offline'):
                service.synthesize('Без подстраховки', engine='edge', voice='male', allow_fallback=False)
            clock.return_value = 41
            service.synthesize('Повторная проверка', engine='edge', voice='male')
            self.assertEqual(edge.call_count, 3)

    def test_parallel_identical_requests_generate_once(self):
        import tts.service as service
        calls = []
        def generate(text, emotion, voice, path):
            calls.append(text)
            time.sleep(.03)
            path.write_bytes(b'audio')
            return TTSResult(str(path), 'silero', emotion, voice, text, 1.)
        with tempfile.TemporaryDirectory() as tmp:
            with patch.object(service, 'CACHE_DIR', Path(tmp)), patch.object(service, 'synthesize_silero', side_effect=generate):
                with ThreadPoolExecutor(4) as pool:
                    results = list(pool.map(lambda _: service.synthesize('Проверка', engine='silero', voice='baya'), range(4)))
            self.assertEqual(len(calls), 1)
            self.assertEqual(sum(result.cached for result in results), 3)

    def test_sentence_without_punctuation_respects_model_limit(self):
        from tts.text import chunk_text
        text = 'очень ' * 100
        chunks = chunk_text(text, max_chars=30)
        self.assertTrue(all(len(chunk) <= 30 for chunk in chunks))
        self.assertEqual(' '.join(chunks), text.strip())

    def test_f5_total_duration_is_distributed_not_repeated(self):
        durations = []
        def original(ref_audio, ref_text, gen_text_batches, fix_duration=None, cross_fade_duration=.2, streaming=False):
            durations.append(fix_duration)
            generated_seconds = fix_duration - 10
            yield np.zeros(round(generated_seconds * 100)), 100, np.zeros((2, 3))
        wrapped = duration_adapter(original, hop_length=10, target_sample_rate=100)
        result = next(wrapped((torch.zeros(1,1000),100), 'референс', ['а','ббб'], fix_duration=30))
        self.assertEqual(len(durations), 2)
        self.assertAlmostEqual(sum(d - 10 for d in durations) - .2, 20)
        self.assertEqual(len(result[0]), 2000)


if __name__ == '__main__':
    unittest.main()
