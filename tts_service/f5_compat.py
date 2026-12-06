"""Распределение общей fix_duration по частям F5 без правок site-packages.
Сервис использует нестриминговый синтез. Части вычисляются последовательно,
чтобы одна модель не запускала несколько тяжёлых операций одновременно.
"""
import functools
import inspect
import numpy as np


def duration_adapter(original, hop_length, target_sample_rate):
    signature = inspect.signature(original)

    @functools.wraps(original)
    def wrapped(*args, **kwargs):
        bound = signature.bind(*args, **kwargs)
        bound.apply_defaults()
        options = dict(bound.arguments)
        batches = options['gen_text_batches']
        fixed = options['fix_duration']
        if fixed is None or len(batches) <= 1 or options.get('streaming'):
            yield from original(*args, **kwargs)
            return
        audio, sr = options['ref_audio']
        ref_seconds = (int(audio.shape[-1] * target_sample_rate / sr) // hop_length) * hop_length / target_sample_rate
        crossfade = options['cross_fade_duration']
        available = fixed - ref_seconds + crossfade * (len(batches) - 1)
        weights = np.array([max(1, len(text.encode('utf-8'))) for text in batches])
        waves, specs, rate = [], [], target_sample_rate
        for text, weight in zip(batches, weights):
            chunk_options = {**options, 'gen_text_batches': [text], 'fix_duration': ref_seconds + available * weight / weights.sum()}
            wave, rate, spec = next(original(**chunk_options))
            if wave is not None:
                waves.append(wave)
                specs.append(spec)
        if not waves:
            yield None, rate, None
            return
        combined = waves[0]
        for wave in waves[1:]:
            n = max(0, min(int(crossfade * rate), len(combined), len(wave)))
            if n:
                fade = np.linspace(0, 1, n)
                combined = np.concatenate([combined[:-n], combined[-n:] * (1 - fade) + wave[:n] * fade, wave[n:]])
            else:
                combined = np.concatenate([combined, wave])
        yield combined, rate, np.concatenate(specs, axis=1)
    return wrapped


def install():
    from f5_tts.infer import utils_infer
    if not getattr(utils_infer.infer_batch_process, '_emotion_avatar_adapter', False):
        wrapper = duration_adapter(utils_infer.infer_batch_process, utils_infer.hop_length, utils_infer.target_sample_rate)
        wrapper._emotion_avatar_adapter = True
        utils_infer.infer_batch_process = wrapper
