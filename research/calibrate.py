"""Выбор порога и весов исключительно на validation; test здесь не загружается для инференса."""
import json
import numpy as np
from sklearn.metrics import f1_score

from .common import CLASSES, ROOT, dataset_id
from .evaluate import collect
from .inference import decide


def calibrate():
    val, probs, _ = collect('validation', ('base', 'tiny'))
    p, y = probs['ensemble'], val.label
    def score(weights, threshold):
        return f1_score(y, decide(p, weights, threshold), labels=range(6), average='macro', zero_division=0)
    thresholds = [0., .3, .35, .4, .45, .5, .55, .6, .7]
    ones = np.ones(6)
    threshold = max(thresholds, key=lambda t: score(ones, t))
    weights = ones.copy()
    for _ in range(2):
        for c in range(6):
            # При равенстве сохраняем текущее значение.
            best = score(weights, threshold)
            chosen = weights[c]
            for w in [.7, .85, 1., 1.2, 1.5, 1.8, 2.2]:
                trial = weights.copy()
                trial[c] = w
                value = score(trial, threshold)
                if value > best + 1e-9:
                    chosen, best = w, value
            weights[c] = chosen
        threshold = max(thresholds, key=lambda t: score(weights, t))
    plain_t = max(thresholds, key=lambda t: score(ones, t))
    if score(weights, threshold) <= score(ones, plain_t) + .002:
        weights, threshold = ones, plain_t
    result = dict(threshold=float(threshold), class_weights=dict(zip(CLASSES, weights.tolist())), dataset_id=dataset_id(),
                  validation_macro_f1=score(weights, threshold), note='Порог, веса и выбор конфигурации определены только по validation. Это настройка решения, не калибровка вероятностей.')
    (ROOT / 'emotion_calibration.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(result, ensure_ascii=False, indent=2))
